# creelbox-runtime-binaries

Runtime binaries and signed runtime manifests that [Creelbox](https://github.com/MFayizE/Creelbox) downloads at launch.

## Workflows

- **`.github/workflows/publish-ffmpeg-packages.yml`** (`workflow_dispatch`): Fetches SHA-256-verified upstream FFmpeg builds (BtbN `gpl-shared` for Windows/Linux and Martin Riedl GPL release builds for macOS), packs deterministic `.tar.br` archives (`scripts/pack-ffmpeg-package.mjs`), attaches `LICENSE-GPLv3.txt`, corresponding FFmpeg source archives, build recipes, and `SHA256SUMS.txt`, and publishes a non-latest `--prerelease` GitHub release after `release-signing` approval.
- **`.github/workflows/publish-runtime-manifest.yml`** (`schedule` daily at 07:17 UTC + `workflow_dispatch`): Generates and validates `runtime-index-v1.json` and `runtime-index-v2.json` from `MFayizE/Creelbox`, signs them with Ed25519 inside the protected `release-signing` environment, and publishes them as the `/releases/latest` release.

## License and corresponding source

FFmpeg is licensed under the GNU General Public License version 3 (GPLv3). Every FFmpeg package release in this repository attaches `LICENSE-GPLv3.txt`, the corresponding FFmpeg source archive, the upstream build recipe / library versions, and `SHA256SUMS.txt`.
