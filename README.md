# Spotifree

Aplikasi streaming musik orisinil yang terinspirasi **Spotify** — web statis + desktop
Electron, semua vanilla HTML/CSS/JS.

## Struktur

```
index.html          web app statis (root) — ES module, audio via Jamendo API + fallback offline
css/style.css       style web (Spotify-like)
js/                 logic web (app/audio/data)
desktop/            app Electron lama (Spotifree 1.0.1) — serve web root via loopback HTTP
ytmusic-desktop/    app Electron utama (Spotifree YT Music) — pemutar YouTube Music,
                    UI liquid glass, build installer Windows
```

## Jalankan web (dev)

Buka `index.html` dengan Live Server, atau tekan F5. Tanpa tahap kompilasi.

## Jalankan app desktop (ytmusic-desktop)

```bash
cd ytmusic-desktop
npm install
npm start            # dev dari source
npm run dist         # build installer Windows (dist/Spotifree YT Music Setup <versi>.exe)
```

App desktop: YouTube Music (youtubei.js), tanpa login, UI liquid glass ala Spotify.
Lihat `ytmusic-desktop/README.md` untuk detail.
