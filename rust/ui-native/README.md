# ui-native — Spotifree Rust native UI

Migrasi paksa UI penuh ke Rust (egui/eframe). v0.1 = fondasi.

## Status (v0.1)

- ✅ Jendela native (eframe/egui) — launch & berjalan di Windows (gnu+MinGW).
- ✅ Data: port `js/data.js` → `src/data.rs` (`Track`, `local_tracks`,
  `fetch_jamendo`, `fetch_itunes`, `fetch_music`).
- ✅ Pemutar: `src/player.rs` (rodio) — antrean, play/pause/next/prev,
  volume; stream URL (preview iTunes/Jamendo) via `reqwest` blocking.
- ✅ UI: panel atas (kontrol + volume), pencarian, daftar katalog lokal/hasil.

## Belum (TODO)

- ⛔ UII fallback sintetis WebAudio (`play_synth` placeholder) — perlu port
  generator (seed→sinyal) atau source audio lokal.
- ⛔ View lain: pustaka, playlist, stats, Wrapped, riwayat, radio tree.
- ⛔ Persistensi (`localStorage` → config file).
- ⛔ Lirik, sleep timer, crossfade, autoplay (logika ada di JS, belum diport).

## Build / jalankan

```sh
# wajib: MinGW bin di PATH (dlltool), cek rust-anything-toolchain memory
export PATH="/d/Website/Spotifree/.tools/mingw/mingw64/bin:$PATH"
cd rust/ui-native
cargo run
```

Gate: `cargo fmt --check` + `cargo clippy -- -D warnings` + `cargo build`.
