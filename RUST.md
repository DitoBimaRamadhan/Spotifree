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

## Migrasi penuh? — status & keputusan (16 unit)

Audit `rust-anything analyze --whole_app` + riset `rust/research/{electron,youtubei.js}.md`:

| Unit | Status | Diport ke Rust? | Alasan |
|---|---|---|---|
| `js/stats/` | ready | ✅ `rust/stats-rs` | murni hitung |
| `js/util/` | ready | ✅ `rust/util-rs` | murni format |
| `ytmusic-desktop/lib/spotifyMatch.js` | (diekstrak) | ✅ `rust/match-rs` | hot loop scoring |
| `js/wasm/` | caution | (sudah output Rust) | binding wasm |
| `ytmusic-desktop/lib/rust-match/*` | caution | (sudah output Rust) | binding wasm node |
| `desktop/main.js`, `desktop/scripts/` | ready | ❌ | repo **stale/redundan** (memory: Desktop merged → main) |
| `js/app.js`, `audio.js`, `radio.js`, `data.js` | caution | ❌ | DOM/WebAudio/fetch — bukan hitung; `data.js` util murni sudah diport |
| `ytmusic-desktop/ui/js/` | caution | ❌ | DOM render |
| `ytmusic-desktop/main.js`, `preload.js` | caution/ready | ❌ | Electron IPC (butuh napi + rewrite) |
| `ytmusic-desktop/smoke-*` | blocked/ready | ❌ | test script / dynamic-code |
| `ytmusic-desktop/lib/downloader.js` `streamfile.js` | blocked | ❌ | I-O/network, dynamic-code |
| `ytmusic-desktop/lib/ytmusic.js` | blocked | ❌ | dynamic-code + youtubei.js |

**Keputusan riset (No-Go untuk rewrite penuh):**
- **Electron → Rust**: Tauri v2 hanya men-*reuse* web UI; shell+IPC harus di-rewrite,
  dan youtubei.js/yt-dlp tetap sidecar. Tidak menghapus JS. **No-Go** bila target
  "seluruh app di Rust termasuk UI" (rewrite egui/iced penuh, tanpa gain fungsional).
  Keep Electron.
- **youtubei.js → Rust**: **tidak ada crate Rust yang setara**. Reimplementasi =
  reverse-engineering greenfield (endpoint InnerTube, protobuf per-client, boot session,
  decipher URL streaming `nsig/sig` — fragile, bergerak). Effort minggu-bulan, beban
  maintenance permanen. **No-Go** — keep sebagai sidecar; port hanya hot loop (sudah).

**Simpulan:** yang diport (match/stats/util) adalah **seluruh logika murni yang
bernilai & feasible** tanpa MSVC (napi) dan tanpa rewrite penetruktif. Sisanya lapisan
platform (Electron, youtubei.js, DOM/WebAudio) — bukan target port.

## Transformasi Tauri v2 (sedang berjalan)

Langkah lanjutan (atas keputusan user): pindahkan shell desktop ke **Tauri v2**
(backend Rust) sambil mempertahankan renderer web (UI ala Spotify) & logika
`youtubei.js` sebagai sidecar Node. Status:

- ✅ **Gate toolchain**: `cargo check`/`build` Tauri v2 sukses dgn toolchain
  gnu+MinGW (tanpa MSVC). Binary PE32+ terbangun.
- ✅ **Backend Rust** (`src-tauri/src/main.rs`): 15 commands (`suggest/search/home/
  explore/stream/upnext/album/playlist/artist/lyrics/importPlaylist/download/downloads/
  versions/offline`) → forward ke sidecar via JSON-RPC over stdio.
- ✅ **Sidecar Node** (`src-tauri/sidecar.cjs`): wrap `lib/*.js` existing
  (ytmusic/downloader/streamfile/spotifyImport) + relay audio server + offline tracks.
  Terverifikasi: `versions`, `offline`, `stream` (balas relay URL + mime).
- ✅ **Bridge UI** (`ui/tauri-bridge.js`): mendefinisikan `window.api` di atas
  `window.__TAURI__.core.invoke` (`withGlobalTauri`). No-op saat berjalan di Electron
  (dev) — preload bridge tetap dipakai.
- ✅ **Streaming end-to-end**: smoke-e2e (search→stream→probe 206) sukses.
- ⏸ **Belum**: verifikasi GUI WebView2 (render/bridge) — butuh WebDriver/uji manual;
  packaging installer Tauri; menghapus Electron.

Catatan: `http.maxHeaderSize` read-only di Node 26 (patch gagal set, tapi agent
undici 256KB tetap aktif via dispatcher). `InnertubeError: PlayerErrorCommand`
sebagian video = isu parser youtubei.js, bukan regresi transformasi.
