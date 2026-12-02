# Spotifree YT Music — Desktop (Windows)

Player musik desktop Windows yang **disokong YouTube Music** — tanpa login, tanpa iklan,
langsung dari katalog YouTube Music. Tampilan meniru **Spotify** (sidebar hitam, bg #121212,
kartu #181818, aksen #1db954, player bar 90px, tipografi Circular-like). Arsitektur layer
music meniru **zyx** (henrywizzrd/zyx): modul music terpisah + session browse/play + cache.

## Stack

- **Electron 36** (Windows desktop, main process + renderer vanilla JS)
- **youtubei.js ^18.3** — klien YouTube Music (InnerTube) dijalankan di main process via IPC
- Pola integrasi di-port dari `src/music/ytmusic.ts` milik zyx (session browse/play,
  `getStreamingData` fallback client, probe URL, up-next, lirik MPLYt)

## Struktur

```
lib/ytmusic.js     lapisan music (youtubei.js): session browse/play, client fallback,
                   probe URL, up-next radio, lirik — meniru src/music/ytmusic.ts zyx
main.js            Electron main tipis: window + wire IPC → lib/ytmusic.js
preload.js        contextBridge → window.api
ui/index.html      shell (rail + topbar + content + playerbar + panel lirik)
ui/css/style.css   identitas Spotify via CSS vars (theme default: spotify)
ui/js/player.js    engine audio + antrian + autofill up-next + playerbar UI
ui/js/views.js     render Home/Search/Koleksi/Album/Playlist/Artis
ui/js/app.js       boot, routing, tema, ambient canvas, lirik
smoke-yt.js        tes live: session + search (node)
smoke-e2e.js       tes live: search → stream playable (node)
```

## Menjalankan

```bash
npm install
npm start
# atau jalankan langsung binary electron: npx electron .
```

## Fitur

- **Beranda**: kệ (shelf) dari home feed YouTube Music
- **Cari**: saran langsung (query + item), hasil Lagu/Video/Album/Artis
- **Pemutaran**: stream audio (mp4a) dgn fallback client IOS→ANDROID→TV→YTMUSIC→WEB,
  probe URL, antrian otomatis "up next" (radio) saat lagu habis
- **Player bar**: play/pause, next/prev, shuffle, repeat (off/all/one), seek, volume, suka
- **Koleksi**: lagu disukai + riwayat putar (localStorage)
- **Album/Playlist/Artis**: halaman detail + daftar lagu
- **Lirik**: panel sinkron dari YouTube Music
- **Tema**: 4 tema warna + background ambient animasi

## Catatan teknis

- `youtubei.js` perlu `Platform.shim.eval = d => new Function(d.output)()` untuk mendekode URL stream.
- File player besar dianalisis sekali lalu di-cache ke `userData/youtubei-cache`.
- Karena audio diputar via `<audio>` (Chromium), link stream hanya dipakai renderer; tidak ada
  CORS issue untuk playback.
