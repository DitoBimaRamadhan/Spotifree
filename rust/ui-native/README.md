# ui-native — Spotifree Rust native UI

Jalur B migrasi desktop: UI penuh Rust (egui/eframe + rodio) + **sidecar Node**
(`ytmusic-desktop/lib/sidecar.js`) untuk youtubei.js/yt-dlp. Tanpa Electron/Chromium
(~25MB vs ~327MB unpacked).

## Status (v1.5.0)

- ✅ Jendela native (eframe/egui) — launch & berjalan di Windows (gnu+MinGW).
- ✅ Data: `src/data.rs` — `Track`, katalog lokal, `fetch_jamendo`, `fetch_itunes`,
  `fetch_music`.
- ✅ Pemutar: `src/player.rs` (rodio) — antrean, play/pause/next/prev, volume,
  shuffle/repeat/kecepatan; stream URL via `reqwest` blocking.
- ✅ **Reuse crate Rust terverifikasi** (rust-anything) via path-dependency:
  - `util-rs::port::fmt_time`, `match-rs::port::score`, `stats-rs::port::tally`.
- ✅ **Sidecar YouTube** (`src/ytclient.rs` → `lib/sidecar.js`): cari + stream audio
  (getAudio, itag 140 AAC) + lirik sinkron YT. rodio dikonfigurasi
  `symphonia-isomp4`+`symphonia-aac` utk decode m4a/mp4.
- ✅ Lirik + sleep timer + synth offline (seed→sinyal).
- ✅ NSIS installer (`packaging/installer.nsi`).

## Belum (TODO)

- ⛔ View lain: pustaka, playlist, Wrapped, crossfade, autoplay lanjutan.
- ⛔ Persistensi (`localStorage` → config file).
- ⛔ Download yt-dlp (sidecar `downloader.js` belum di-wire).

## Build / jalankan

```sh
# wajib: MinGW bin di PATH (dlltool), cek rust-anything-toolchain memory
export PATH="/d/Website/Spotifree/.tools/mingw/mingw64/bin:$PATH"
cd rust/ui-native
cargo run
```

Gate: `cargo fmt --check` + `cargo clippy -- -D warnings` + `cargo build`.
