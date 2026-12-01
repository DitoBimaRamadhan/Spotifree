# Spotifree — Desktop App

Aplikasi **streaming musik** desktop (Electron) dengan antarmuka bergaya modern yang terinspirasi Spotify — tapi audio sumbernya legal:

- **iTunes Search API** — preview 30 detik dari katalog mainstream (Adele, dll.)
- **Jamendo** — lagu full-length bebas royalti
- **Katalog offline** — generator sintetis WebAudio (fallback saat offline)
- **File lokal** — putar file audio milikmu sendiri

Tema: amber hangat di atas charcoal gelap. Dibangun dengan vanilla JS (ES modules) + Electron; tanpa framework frontend.

## Struktur

```
index.html           Shell aplikasi (rail navigasi, player bar, views)
css/style.css        Design tokens + styling (responsive, dark/light)
js/data.js           Katalog + provider (iTunes/Jamendo/lokal)
js/audio.js          Mesin audio (player + generator WebAudio)
js/app.js            Router hash, render view, state (likes/playlists/lokal)
desktop/main.js      Proses utama Electron (HTTP loopback + CSP)
desktop/package.json electron-builder config (NSIS installer)
desktop/scripts/     copy-web + smoke test
```

## Menjalankan

**Mode web (browser)** — butuh HTTP server (ES modules diblokir `file://`):

```bash
# dari folder repo
python -m http.server 8080
# buka http://localhost:8080
```

**Mode desktop**:

```bash
cd desktop
npm install
npm start
```

## Build installer

```bash
cd desktop
npm run dist        # menghasilkan dist/Spotifree Setup <versi>.exe
```

## Lisensi

MIT — lihat [LICENSE](LICENSE). Konten musik tunduk pada lisensi provider masing-masing (iTunes previews / Jamendo CC).
