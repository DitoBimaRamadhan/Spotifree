# Spotifree — Desktop (Windows)

v1.4.3

Player musik desktop Windows yang **disokong YouTube Music** — tanpa login, tanpa iklan,
langsung dari katalog YouTube Music. UI bergaya **liquid glass**: panel frosted transparan
(backdrop blur + saturasi) di atas latar gradient ambient hidup, dengan hierarki ala
**Spotify** (sidebar hitam, aksen #1db954, tipografi Circular-like). Arsitektur layer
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
ui/css/style.css   liquid glass + identitas Spotify via CSS vars (theme default: spotify)
ui/js/player.js    engine audio + antrian + autofill up-next + playerbar UI
ui/js/views.js     render Home/Search/Koleksi/Album/Playlist/Artis
ui/js/app.js       boot, routing, tema, ambient canvas, lirik
smoke-yt.js        tes live: session + search (node)
smoke-e2e.js       tes live: search → stream playable (node)
```

## Menjalankan

```bash
npm install
npm start            # dev — jalankan dari source (ui/ live)
# atau jalankan langsung binary electron: npx electron .
```

## Build installer Windows

```bash
npm run dist        # electron-builder → dist/Spotifree Setup 1.4.1.exe
```

Install hasil build untuk memakai versi terbaru UI — exe ter-install membaca snapshot build,
bukan source secara langsung.

## UI / UX

- **Liquid glass**: sidebar, konten, topbar, player bar, kartu, modal & panel lirik memakai
  `backdrop-filter: blur(...) saturate(...)` di atas latar canvas ambient animasi (gradient
  blobs dengan warna aksen tema). Toggle **Glass: On/Off** di sidebar mematikan efek frosted.
- **Tema**: 4 tema (`spotify`, `midnight`, `mint`, `aurora`) — mengubah palet `--accent`
  dan ambience.
- **Aksesibilitas**: fallback solid di `@media (prefers-reduced-transparency: reduce)` dan
  `@supports not (backdrop-filter)` — warna layering gelap premium saat pengurangan transparansi.

## Fitur

- **Beranda**: kệ (shelf) dari home feed YouTube Music
- **Cari**: saran langsung (query + item), hasil Lagu/Video/Album/Artis
- **Pemutaran**: stream audio (mp4a) dgn fallback client IOS→ANDROID→TV→YTMUSIC→WEB,
  probe URL, antrian otomatis "up next" (radio) saat lagu habis
- **Player bar**: play/pause, next/prev, shuffle, repeat (off/all/one), seek, volume, suka
- **Koleksi**: lagu disukai + riwayat putar (localStorage)
- **Album/Playlist/Artis**: halaman detail + daftar lagu
- **Lirik**: panel sinkron dari YouTube Music
- **Tema**: 4 tema warna + background ambient animasi (terraform), toggle Glass On/Off

## Catatan teknis

- `youtubei.js` perlu `Platform.shim.eval = d => new Function(d.output)()` untuk mendekode URL stream.
- File player besar dianalisis sekali lalu di-cache ke `userData/youtubei-cache`.
- Karena audio diputar via `<audio>` (Chromium), link stream hanya dipakai renderer; tidak ada
  CORS issue untuk playback.
- Relay `ytstream://`: `protocol.handle` cache URL stream ter-resolve, teruskan upstream
  googlevideo. Header `Range: bytes=0-` tak-terbatas diubah jadi byte-range terbatas
  (chunk ≤ 1 MB). Edge YouTube menolak Range tak-terbatas (HTTP 403); tanpa relay ini,
  playback `<audio>` gagal.
- Pemutaran tahan-gangguan: kegagalan transien di-retry (≤2×, resolve segar) lalu lanjut dari
  posisi terputus; relay upstream dibatasi waktu (15s) agar stall tidak menggantung lagu.
- `lib/streamfile.js`: cadangan full-durasi via yt-dlp (bestaudio utuh, tanpa ffmpeg), dilayani
  dari file lokal; relay utamakan file penuh, fallback ke proxy googlevideo.
