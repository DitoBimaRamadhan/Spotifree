# Port Rust (wasm)

Hot loop murni diport ke Rust via `rust-anything`, dibangun sbg modul
**wasm-bindgen** (bukan napi — toolchain link di mesin ini hanya gnu+MinGW+wasm).

## Crate

| Crate | Unit asal | Ekspor | Verifikasi |
|---|---|---|---|
| `rust/match-rs` | `ytmusic-desktop/lib/spotifyMatch.js` | `score` (pencocokan judul/artis/durasi Spotify→YT) | 109/109 kasus, 1.24× lebih cepat |

Lolos `rust-anything gate` (fmt, clippy -D warnings, cargo test, tanpa
`unsafe`, tanpa `panic!`/`unwrap` di jalur error).

## Bagaimana terhubung

- **Electron** (`ytmusic-desktop/lib/spotifyMatch.js`): memakai salinan embedded
  `ytmusic-desktop/lib/rust-match/` (index.cjs + pkg/match_rs.js + wasm) → `score` native.
  Fallback ke implementasi JS bila salinan tidak ada.
  *Catatan:* salinan `lib/rust-match/` harus sinkron dengan `rust/match-rs` (proses
  `npm run dist` TIDAK otomatis menyalin; ulangi `cp ../rust/match-rs/{index.cjs} pkg/...`
  ke `lib/rust-match/` setelah rebuild `rust/match-rs`).

## Verifikasi wiring (terauto)

- **Electron**: smoke test asli menjalankan `spotifyImport → lib/spotifyMatch
  → lib/rust-match` di dalam runtime Electron dgn mock `searchFn` (tanpa jaringan):
  `score` native (1 / 0.75), `matchTrack` cocok, `importSpotifyPlaylist` handling
  non-link → semua pass.

Node `pkg/` (dipakai Electron) di-commit; `target/` di-ignore.

## Keputusan riset (No-Go untuk rewrite penuh)

- **Electron → Rust**: Tauri v2 hanya men-*reuse* web UI; shell+IPC harus di-rewrite,
  dan youtubei.js/yt-dlp tetap sidecar. Tidak menghapus JS. **No-Go** (keep Electron).
- **youtubei.js → Rust**: **tidak ada crate Rust yang setara**. Reimplementasi =
  reverse-engineering greenfield (endpoint InnerTube, protobuf per-client, boot session,
  decipher URL streaming `nsig/sig` — fragile, bergerak). Effort minggu-bulan, beban
  maintenance permanen. **No-Go** — keep sebagai sidecar; port hanya hot loop (sudah).

**Simpulan:** yang diport (`match-rs`) adalah logika murni yang bernilai & feasible
tanpa MSVC (napi) dan tanpa rewrite penetruktif. Sisanya lapisan platform (Electron,
youtubei.js, DOM/WebAudio) — bukan target port. Archiv `rust/stats-rs` & `rust/util-rs`
(wasm web) dihapus bersama proyek web `js/`, `css/`, `app.html` (2026-12-11).

## Transformasi Tauri v2 (dieksperimen, kemudian dihentikan)

**Dihentikan (dikeluarkan dari repo)**: verifikasi render GUI WebView2 masih hitam
(blokir), sementara Electron stabil sudah diverifikasi (stream audio/mp4 probe 206,
semua lagu). Keep Electron.

Sisa catatan asli: `http.maxHeaderSize` read-only di Node 26; `InnertubeError:
PlayerErrorCommand` sebagian video = isu parser youtubei.js.
