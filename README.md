# creelbox-runtime-binaries

Runtime binaries [Creelbox](https://github.com/MFayizE/Creelbox) downloads at
first launch. Nothing here is built in this repository.

## What the releases hold

FFmpeg packages, one per platform, in the layout Creelbox expects: a
Brotli-compressed tar holding `ffmpeg`, `ffprobe`, any shared libraries they
need, and `NOTICE.txt`.

## Where they came from

These are **mirrored, byte for byte**, from
[`antonio-orionus/arroxy-runtime-binaries`](https://github.com/antonio-orionus/arroxy-runtime-binaries),
the runtime bucket of [Arroxy](https://github.com/Arroxy/Arroxy), the project
Creelbox is forked from. Each release here keeps the upstream tag and file name
it was copied from, so a mirror can be checked against its source by name alone.

They are not rebuilt, repacked or patched. Every file matches the `sha256` that
`src/main/services/binary/FfmpegPackagePins.ts` has always pinned, and those
pins did not change when Creelbox began serving them — only the host did. The
app rejects a package whose hash does not match, whoever served it, so the
hashes in that file are the thing to trust, not this sentence.

This mirror exists so Creelbox does not depend on a bucket it does not control.
Upstream's URL is kept in each pin's `mirrors`, so the original still serves as
a fallback.

FFmpeg is licensed under the LGPL/GPL; see `NOTICE.txt` inside each package for
the terms the build was made under.

## Replacing a mirror with a Creelbox build

When Creelbox builds its own FFmpeg packages, follow `dev-docs/ffmpeg-packages.md`
in the main repository: build, publish here as a new non-latest release, then
replace the entries in `FfmpegPackagePins.ts`. A version changes only through a
reviewed commit to that file.
