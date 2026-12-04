# Port Rust (wasm)

Hot loop & util murni diport ke Rust via `rust-anything`, dibangun sbg modul
**wasm-bindgen** (bukan napi — toolchain link di mesin ini hanya gnu+MinGW+wasm).

## Crate

| Crate | Unit asal | Ekspor | Verifikasi |
|---|---|---|---|
| `rust/match-rs` | `ytmusic-desktop/lib/spotifyMatch.js` | `score` (pencocokan judul/artis/durasi Spotify→YT) | 109/109 kasus, 1.24× lebih cepat |
| `rust/util-rs` | `js/util/format.js` | `coverStyle`, `initials`, `fmtTime`, `core` | 48/48 |
| `rust/stats-rs` | `js/stats/tally.js` | `tally`, `topTrackIds`, `recentTracks`, `wrappedData` | 292/292 |

Semua lolos `rust-anything gate` (fmt, clippy -D warnings, cargo test, tanpa
`unsafe`, tanpa `panic!`/`unwrap` di jalur error).

## Bagaimana terhubung

- **Electron** (`ytmusic-desktop/lib/spotifyMatch.js`): memakai salinan embedded
  `ytmusic-desktop/lib/rust-match/` (index.cjs + pkg/match_rs.js + wasm) → `score` native.
  Fallback ke implementasi JS bila salinan tidak ada.
  *Catatan:* salinan `lib/rust-match/` harus sinkron dengan `rust/match-rs` (proses
  `npm run dist` TIDAK otomatis menyalin; ulangi `cp ../rust/match-rs/{index.cjs} pkg/...`
  ke `lib/rust-match/` setelah rebuild `rust/match-rs`).
- **Browser** (`js/util/format.js`, `js/stats/tally.js`): impor `js/wasm/util_rs.js` /
  `js/wasm/stats_rs.js` (output `wasm-bindgen --target web`) + `init({module_or_path})`.
  Argumen/return lewat `JSON.stringify`/`JSON.parse` (binding rust-anything memakai
  string JSON). Fallback JS bila wasm gagal dimuat.
- `app.html` CSP: `connect-src 'self' https:` (perlu utk fetch wasm lokal).

## Verifikasi wiring (terauto)

- **Electron**: smoke test asli menjalankan `spotifyImport → lib/spotifyMatch
  → lib/rust-match` di dalam runtime Electron dgn mock `searchFn` (tanpa jaringan):
  `score` native (1 / 0.75), `matchTrack` cocok, `importSpotifyPlaylist` handling
  non-link → semua pass.
- **Browser**: Playwright memuat `app.html`; kedua `.wasm` (util+stats) diambil
  HTTP 200, fungsi native return benar, tanpa console error (selain error API
  Jamendo eksternal yang sudah ada & di-fallback).

## Rebuild wasm web (setelah ubah `src/port.rs`)

```sh
cd rust/util-rs
cargo build --release --target wasm32-unknown-unknown
wasm-bindgen target/wasm32-unknown-unknown/release/util_rs.wasm --target web --out-dir pkg-web
cp pkg-web/util_rs.js pkg-web/util_rs_bg.wasm ../../js/wasm/
# ulangi utk stats-rs, match-rs (match hanya utk Electron: pakai `index.cjs` node output)
```

Node `pkg/` (dipakai Electron) di-commit; `pkg-web/` & `target/` di-ignore.

## Tidak diport (sengaja)

`ytmusic-desktop/lib/` (downloader/streamfile/ytmusic — network/I-O, sebagian
dynamic-code/youtubei.js), `ytmusic-desktop/main.js`/`preload.js`/`smoke-*`,
`js/app.js`/`audio.js`, `ytmusic-desktop/ui/js/`. Semua I-O/DOM-bound; port tak
memberi percepatan & membawa risiko.
