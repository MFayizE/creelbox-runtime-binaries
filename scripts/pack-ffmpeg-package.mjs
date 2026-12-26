#!/usr/bin/env node
// Deterministic FFmpeg .tar.br packager for MFayizE/creelbox-runtime-binaries.
// Zero external dependencies: writes POSIX ustar headers (flat filenames + symlinks,
// mtime=2000-01-01T00:00:00Z, uid=0, gid=0, 'en' collation) and compresses with
// Node's built-in large-window Brotli (quality 11, lgwin 30), matching Creelbox's
// scripts/build/ffmpegPackage.ts and FfmpegPackageMaterializer.ts.
import {createHash} from 'node:crypto'
import fs from 'node:fs'
import fsPromises from 'node:fs/promises'
import path from 'node:path'
import {Readable} from 'node:stream'
import {pipeline} from 'node:stream/promises'
import {fileURLToPath} from 'node:url'
import {constants as zlibConstants, createBrotliCompress} from 'node:zlib'

const REPO = 'MFayizE/creelbox-runtime-binaries'
const NOTICE_NAME = 'NOTICE.txt'
const PACKAGE_MTIME_SEC = Math.floor(Date.parse('2000-01-01T00:00:00.000Z') / 1000)
const BROTLI_LARGE_WINDOW_BITS = 30

function executableName(platform, name) {
	return platform === 'win32' ? `${name}.exe` : name
}

function isPackagedFfmpegFile(platform, name) {
	if (name === executableName(platform, 'ffmpeg') || name === executableName(platform, 'ffprobe')) return true
	if (platform === 'win32') return /^(avcodec|avdevice|avfilter|avformat|avutil|postproc|swresample|swscale)-\d+\.dll$/.test(name)
	if (platform === 'linux') return /^lib(avcodec|avdevice|avfilter|avformat|avutil|postproc|swresample|swscale)\.so(\.\d+)*$/.test(name)
	return false
}

function writeOctal(buf, offset, length, value) {
	const str = value.toString(8).padStart(length - 1, '0')
	if (str.length >= length) throw new Error(`Octal overflow for value ${value} in field length ${length}`)
	buf.write(str, offset, length - 1, 'ascii')
	buf[offset + length - 1] = 0
}

function createUstarHeader({name, mode, size, mtime, typeflag, linkname = ''}) {
	if (Buffer.byteLength(name, 'utf8') > 100) throw new Error(`Filename exceeds ustar 100-byte limit: ${name}`)
	if (Buffer.byteLength(linkname, 'utf8') > 100) throw new Error(`Link target exceeds ustar 100-byte limit: ${linkname}`)
	const header = Buffer.alloc(512, 0)
	header.write(name, 0, 100, 'utf8')
	writeOctal(header, 100, 8, mode)
	writeOctal(header, 108, 8, 0) // uid
	writeOctal(header, 116, 8, 0) // gid
	writeOctal(header, 124, 12, size)
	writeOctal(header, 136, 12, mtime)
	header.fill(0x20, 148, 156) // checksum placeholder spaces
	header.write(typeflag, 156, 1, 'ascii')
	if (linkname) header.write(linkname, 157, 100, 'utf8')
	header.write('ustar\0', 257, 6, 'ascii')
	header.write('00', 263, 2, 'ascii')
	let sum = 0
	for (let i = 0; i < 512; i++) sum += header[i]
	const chk = sum.toString(8).padStart(6, '0')
	header.write(chk, 148, 6, 'ascii')
	header[154] = 0
	header[155] = 0x20
	return header
}

async function* generateTarStream(inputs) {
	for (const input of inputs) {
		if (input.kind === 'link') {
			yield createUstarHeader({
				name: input.name,
				mode: 0o777,
				size: 0,
				mtime: PACKAGE_MTIME_SEC,
				typeflag: '2',
				linkname: input.linkTarget
			})
			continue
		}
		const mode = input.name === NOTICE_NAME ? 0o644 : 0o755
		yield createUstarHeader({
			name: input.name,
			mode,
			size: input.size,
			mtime: PACKAGE_MTIME_SEC,
			typeflag: '0'
		})
		for await (const chunk of fs.createReadStream(input.source)) {
			yield chunk
		}
		const rem = input.size % 512
		if (rem !== 0) yield Buffer.alloc(512 - rem, 0)
	}
	// End-of-archive: two 512-byte zero blocks
	yield Buffer.alloc(1024, 0)
}

async function collectInputs(platform, fromDir, noticePath) {
	const inputs = []
	for (const name of (await fsPromises.readdir(fromDir)).sort()) {
		if (!isPackagedFfmpegFile(platform, name)) continue
		const source = path.join(fromDir, name)
		const stat = await fsPromises.lstat(source)
		if (stat.isSymbolicLink()) inputs.push({kind: 'link', name, source, size: 0, linkTarget: await fsPromises.readlink(source)})
		else if (stat.isFile()) inputs.push({kind: 'file', name, source, size: stat.size})
	}
	const notice = await fsPromises.stat(noticePath)
	inputs.push({kind: 'file', name: NOTICE_NAME, source: noticePath, size: notice.size})
	for (const name of ['ffmpeg', 'ffprobe']) {
		if (!inputs.some(input => input.kind === 'file' && input.name === executableName(platform, name))) {
			throw new Error(`${executableName(platform, name)} missing from ${fromDir}`)
		}
	}
	return inputs.sort((a, b) => a.name.localeCompare(b.name, 'en'))
}

async function sha256File(filePath) {
	const hash = createHash('sha256')
	await pipeline(fs.createReadStream(filePath), hash)
	return hash.digest('hex')
}

function option(args, name) {
	const idx = args.indexOf(name)
	return idx >= 0 ? args[idx + 1] : undefined
}

function required(args, name) {
	const val = option(args, name)
	if (!val) throw new Error(`${name} is required`)
	return val
}

async function main() {
	const args = process.argv.slice(2)
	const platform = required(args, '--platform')
	const arch = required(args, '--arch')
	const version = required(args, '--version')
	const tag = required(args, '--tag')
	const fromDir = required(args, '--from')
	const outDir = required(args, '--out')
	const noticePath = option(args, '--notice') ?? path.join(path.dirname(fileURLToPath(import.meta.url)), NOTICE_NAME)

	if (!['win32', 'darwin', 'linux'].includes(platform)) throw new Error(`Unsupported platform: ${platform}`)
	if (!['x64', 'arm64'].includes(arch)) throw new Error(`Unsupported arch: ${arch}`)

	const inputs = await collectInputs(platform, fromDir, noticePath)
	await fsPromises.mkdir(outDir, {recursive: true})
	const assetName = `creelbox-ffmpeg-${platform}-${arch}.tar.br`
	const archivePath = path.join(outDir, assetName)
	const sizeHint = inputs.reduce((sum, input) => sum + input.size, 0)
	const brotli = createBrotliCompress({
		params: {
			[zlibConstants.BROTLI_PARAM_QUALITY]: zlibConstants.BROTLI_MAX_QUALITY,
			[zlibConstants.BROTLI_PARAM_LARGE_WINDOW]: 1,
			[zlibConstants.BROTLI_PARAM_LGWIN]: BROTLI_LARGE_WINDOW_BITS,
			[zlibConstants.BROTLI_PARAM_SIZE_HINT]: sizeHint
		}
	})

	await pipeline(Readable.from(generateTarStream(inputs)), brotli, fs.createWriteStream(archivePath))
	const [stat, sha256] = await Promise.all([fsPromises.stat(archivePath), sha256File(archivePath)])

	const entry = {
		id: 'ffmpeg',
		version,
		platform,
		arch,
		url: `https://github.com/${REPO}/releases/download/${tag}/${assetName}`,
		mirrors: [],
		size: stat.size,
		sha256,
		format: 'tar.br',
		ffmpegPath: executableName(platform, 'ffmpeg'),
		ffprobePath: executableName(platform, 'ffprobe'),
		files: inputs.filter(input => input.kind === 'file').map(input => ({path: input.name, size: input.size})),
		links: inputs.filter(input => input.kind === 'link').map(input => ({path: input.name, target: input.linkTarget ?? ''}))
	}

	const entryPath = archivePath.replace(/\.tar\.br$/, '.entry.json')
	await fsPromises.writeFile(entryPath, `${JSON.stringify(entry, null, 2)}\n`)
	console.log(`Wrote ${archivePath} (${entry.size} bytes, sha256 ${entry.sha256})`)
	console.log(`Wrote ${entryPath}`)
}

main().catch(error => {
	console.error(error instanceof Error ? error.message : String(error))
	process.exit(1)
})
