# Spotifree

Aplikasi streaming musik orisinil yang terinspirasi **Spotify** — web statis + desktop
Electron, semua vanilla HTML/CSS/JS.

## Struktur

```
index.html          web app statis (root) — ES module, audio via Jamendo/iTunes API + fallback offline
css/style.css       style web (Spotify-like)
js/                 logic web (app/audio/data)
js/wasm/           modul Rust (wasm) utk util & stats — dimuat dgn fallback JS
rust/              crate Rust (match/util/stats) — lihat RUST.md
ytmusic-desktop/    app Electron utama — pemutar YouTube Music (youtubei.js),
                    UI liquid glass ala Spotify, build installer Windows
```

> Detail port Rust (wasm) — hot loop `score` + util/stats — ada di [RUST.md](RUST.md).

## Fitur utama (ytmusic-desktop v1.5.0)

- Setutar/mencari YouTube Music tanpa login (youtubei.js), auto-advance radio.
- **E**alan (Tema)** setiap boot: hitam + hijau `#1db954`, glass on — tampilan konsisten ala Spotify.
- Antrian: urutkan ulang, hapus, kosongkan.
- Playlist CRUD: buat, rename, hapus, simpan lagu yang sedang diputar, import dari Spotify.
- Mulai Radio dari artis/album.
- Kecepatan putar (1×/1.25×/1.5×/2×), sleep timer.
- Lirik, suka, riwayat, unduh (yt-dlp), tema multiple.
- **Offline (demo)**: 8 lagu sintesis original bawaan — bisa diputar tanpa internet.
- Font lokal (Syne + Work Sans) — tanpa CDN.

## Fitur web app (v1.5.0)

- Pemutar lengkap: putar/jeda, next/prev, acak, ulang (semua/satu), seek waktu, volume.
  Antrean (drawer): lihat, lompat, hapus satu per satu.
- Radio dari satu lagu (artis → album → katalog). Feed "Rilisan Baru" disortir tanggal rilis.
  Jelajah 10 genre.
- Lirik sinkron (LRCLIB), sleep timer preset (15/30/60 mnt), crossfade antar lagu.
- Playlist pengguna: buat, tambah lagu, "putar berikutnya", hapus lagu, hapus playlist; sukai lagu;
  musik lokal offline (hingga 50 file).
- Beranda adaptif waktu (pagi/siang/malam), seksi "Baru Diputar" & "Dibuat untukmu" dari riwayat.
  Statistik (menit, top artis/lagu) dan "Spotifree Wrapped" tahunan.
- Persistensi preferensi player (volume/acak/ulang/crossfade) di localStorage.
- Sumber audio: iTunes Search API + Jamendo API, fallback katalog sintetis WebAudio saat offline.

## Keandalan streaming (v1.4.1)

- Relay audio menangani upstream yang mengabaikan `Range` (200 penuh) → di-buffer & dilayani benar.
- Retry jendela kecil saat upstream menolak range lebar; kegagalan fallback tidak merusak cache track.
- Pemutar me-retry sekali dengan resolve segar sebelum skip (tahan URL basi/transien).
- Retry memakai `{force:true}` — cache URL dibuang & di-resolve ulang, bukan memakai URL mati yang sama.
- Pemutaran penuh durasi: generator web memicu akhir tepat pada durasi penuh (ekor utuh, seek 100%).
- Pemutar me-retry (≤2×) dengan resolve segar lalu melanjutkan dari posisi terputus; skip hanya jika gagal terus.
- Relay upstream diberi batas waktu (15s) sehingga stall tidak menggantung lagu.
- Full-durasi stream: URL googlevideo sering hanya melayani ±1MB → relay kini mengunduh
  berkas penuh via yt-dlp dan melayani byte-range dari file lokal (jamin tuntas sampai durasi penuh).

## Jalankan web (dev)

Buka `index.html` dengan Live Server, atau tekan F5. Tanpa tahap kompilasi.

## Jalankan app desktop (ytmusic-desktop)

```bash
cd ytmusic-desktop
npm install
npm start            # dev dari source
npm run dist         # build installer Windows (dist/Spotifree Setup <versi>.exe)
```

## Installer Windows

Unduh dari [GitHub Releases](https://github.com/DitoBimaRamadhan/Spotifree/releases/latest)
(`Spotifree Setup <versi>.exe`, ~100 MB, NSIS one-click).

> Catatan: build saat ini **belum ditandatangani** — Windows SmartScreen mungkin menampilkan
> peringatan; pilih *More info → Run anyway*.

Lihat `ytmusic-desktop/README.md` untuk detail teknis.
