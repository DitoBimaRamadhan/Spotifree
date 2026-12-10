# Spotifree

Aplikasi desktop pemutar musik terinspirasi **Spotify** — Electron (YouTube Music), UI bahasa Indonesia, semua vanilla HTML/CSS/JS. Tanpa framework, tanpa dependensi eksternal untuk renderer.

## Struktur

```
ytmusic-desktop/
  main.js            proses utama Electron; renderer = ui/index.html
  preload.js         jembatan API aman (contextBridge)
  lib/ytmusic.js     klien YouTube Music via youtubei.js (cari, stream, lirik, koleksi)
  lib/sidecar.js     server RPC JSON-lines (opsional)
  lib/downloader.js  unduhan lagu via yt-dlp
  lib/streamfile.js  layani byte-range audio dari file lokal
  lib/spotifyImport.js impor playlist/album Spotify
  ui/index.html      renderer (liquid glass ala Spotify)
  ui/css/style.css   gaya
  ui/js/app.js       navigasi, konteks menu, now-playing besar
  ui/js/player.js    mesin audio, antrian, sleep timer, kecepatan, crossfade
  ui/js/views.js     rendering beranda/cari/koleksi/unduhan/wrapped
  smoke-*.js         tes asap youtubei.js
```

## Fitur utama (v1.5.0)

- **Cari & putar** YouTube Music tanpa login (youtubei.js), auto-advance radio antar lagu.
- **Antrian**: urutkan ulang (drag & drop), hapus, kosongkan, simpan antrian sebagai playlist.
- **Playlist CRUD**: buat, ganti nama, hapus, simpan lagu, impor playlist/album Spotify.
- **Lagu disukai**: kartu khusus di Koleksi, putar semua.
- **Simpan album + ikuti artis** dari halaman detailnya.
- **Cari terakhir** di halaman cari.
- **Tombol kembali** (nav stack) antar album/artis/halaman.
- **Crossfade** (0/3/5 detik), kecepatan putar (1×–2×), sleep timer, shuffle/repeat (tersimpan).
- **Lirik sinkron**, suka, riwayat putar, unduhan, Wrapped tahunan.
- **OS media controls**: play/pause/prev/next/seek dari tombol media Windows & notifikasi.
- **Offline (demo)**: 8 lagu sintesis original bawaan.
- **Tema multiple** + glass, font lokal (Syne + Work Sans) — tanpa CDN.

> Detail teknis: [ytmusic-desktop/README.md](ytmusic-desktop/README.md).

## Pengembangan

```bash
cd ytmusic-desktop
npm install
npm start      # dev dari source (Electron)
npm run dist   # build installer Windows (dist/Spotifree Setup <versi>.exe)
```

## Installer Windows

Unduh dari [GitHub Releases](https://github.com/DitoBimaRamadhan/Spotifree/releases/latest)
(`Spotifree Setup <versi>.exe`, ~100 MB, NSIS one-click).

> Catatan: build saat ini **belum ditandatangani** — Windows SmartScreen mungkin menampilkan peringatan; pilih *More info → Run anyway*.

Lihat `AGENTS.md` untuk konvensi pengembangan dan `RUST.md` untuk dokumentasi port Rust (wasm).
