# Spotifree — Customize Spotify from the command line

Cross-platform CLI + installer replicating [DitoBimaRamadhan/Spotifree](https://github.com/DitoBimaRamadhan/Spotifree)
— a command-line tool that customizes the official Spotify desktop client (a rebranded
fork of Spicetify CLI, LGPL-2.1). Also ships a landing site and an Electron desktop
music-streaming app (`desktop-app/`).

## Layout

```
cli/          Go CLI replica (module github.com/spotifree/cli)
  dist/       cross-compiled binaries (linux/darwin/windows × amd64/arm64)
  Themes/     bundled default theme
  Extensions/ bundled extensions
  CustomApps/ bundled custom apps
  jsHelper/   JS helper + built spicetifyWrapper.js bundle
index.html     Landing/docs site for the CLI (plus css/, js/)
css/          styles for the landing site
js/           scripts for the landing site
packaging/    NSIS installer script (setup.nsi)
Spotifree.setup.exe     CLI Windows installer (built from packaging/setup.nsi)
desktop-app/  Electron desktop music-streaming app (iTunes/Jamendo previews, offline) — see desktop-app/README.md
```

## Install

**Windows** — run `Spotifree.setup.exe` (installs to `%LOCALAPPDATA%\Spotifree`, adds to PATH).

**macOS / Linux** — use a portable binary from `cli/dist/`:

```bash
chmod +x spotifree-$(uname -s | tr A-Z a-z)-$(uname -m)
sudo mv spotifree-* /usr/local/bin/spotifree
```

## Releases

All installers and builds are published as GitHub release assets:

<https://github.com/DitoBimaRamadhan/Spotifree/releases>

**CLI — v0.0.5**
- `Spotifree.setup.exe` — Windows installer (NSIS)
- `spotifree-linux-{amd64,arm64}` — portable Linux builds
- `spotifree-darwin-{amd64,arm64}` — portable macOS builds
- `spotifree-windows-{amd64,arm64}` — portable Windows builds

**Desktop app — v1.0.1**
- `Spotifree.setup.exe` — Windows installer (Electron)
- `Spotifree-win-x64-package.zip` — packaged Windows x64 build
- `SHA256SUMS` — checksums

## Build

```bash
# CLI (Windows)
cd cli
go build -ldflags "-X main.version=0.0.5" -o spotifree.exe .

# Cross-compile all targets
for os in linux darwin windows; do
  for arch in amd64 arm64; do
    GOOS=$os GOARCH=$arch CGO_ENABLED=0 go build \
      -ldflags "-X main.version=0.0.5" -o dist/spotifree-$os-$arch .
  done
done

# jsHelper bundle
npx --yes esbuild src/jsHelper/spicetifyWrapper/index.js --bundle \
  --format=iife --target=chrome108 --minify \
  --outfile=jsHelper/spicetifyWrapper.js

# Windows installer (requires NSIS)
"C:\Program Files (x86)\NSIS\makensis.exe" packaging/setup.nsi
```

## Desktop app (`desktop-app/`)

Aplikasi streaming musik desktop (Electron) bergaya modern: preview 30 detik dari iTunes
Search API, lagu full-length Jamendo, fallback offline (generator WebAudio), dan putar file
lokal. Unduh installer Windows di [release v1.0.1](https://github.com/DitoBimaRamadhan/Spotifree/releases/tag/v1.0.1);
lihatatdesktop-app/README.md`](desktop-app/README.md) untuk detail & build installer.

## Fidelity notes

Reproduced faithfully: full command surface (`backup apply refresh restore clear
enable-devtools watch restart auto` + `config color path spotify-updates config-dir update`),
config model (`config-xpui.ini`), color engine (18 base colors), cross-platform path
auto-detection, backup→extract→preprocess→inject pipeline, themes/extensions/custom-apps,
watch mode, self-update.

Not reproduced 1:1 (upstream uses version-specific reverse-engineered byte patches): V8
snapshot extraction, `css-map.json` minified-class rewriting, full `expose_apis` API-leak
injection, `offline.bnk` / executable patches for devtools & update-blocking (this replica
uses prefs/marker equivalents instead). See `cli/README.md`.

## License

LGPL-2.1. Spotifree is a rebranded fork of Spicetify CLI; copyright belongs to the original
Spicetify contributors. Not affiliated with Spotify AB.
