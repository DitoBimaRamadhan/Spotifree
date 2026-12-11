// ytmusic-desktop — Electron main process (thin shell).
// YouTube Music logic lives in lib/ytmusic.js; downloads use lib/downloader.js (yt-dlp).
const { app, BrowserWindow, ipcMain, protocol, net, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

// YouTube sends ~18 KB of response headers; Electron's bundled Node caps
// headers at 16 KB, so every fetch to youtube.com dies with
// UND_ERR_HEADERS_OVERFLOW ("TypeError: fetch failed"). Raise the limit and
// route global fetch through an undici agent that honours it. Must run before
// youtubei.js creates any client.
(function patchFetchHeaderLimit() {
  try {
    const http = require('node:http');
    http.maxHeaderSize = 256 * 1024;
    const undici = require('undici');
    const agent = new undici.Agent({ maxHeaderSize: 256 * 1024, connect: { maxHeaderSize: 256 * 1024 } });
    const origFetch = globalThis.fetch;
    globalThis.fetch = (input, init = {}) => origFetch(input, { ...init, dispatcher: init.dispatcher || agent });
  } catch (e) {
    console.error('fetch header-limit patch failed:', e?.message || e);
  }
})();

const { createClient } = require('./lib/ytmusic.js');
const { importSpotifyPlaylist } = require('./lib/spotifyImport.js');
const { createDownloader } = require('./lib/downloader.js');
const { createStreamFileServer } = require('./lib/streamfile.js');

const userData = app.getPath('userData');
const yt = createClient(path.join(userData, 'youtubei-cache'));
const downloader = createDownloader({
  baseDir: userData,
  getStream: (videoId) => yt.getAudio(videoId),
});

// Cadangan full-durasi via yt-dlp: unduh berkas penuh sekali, layani dari file.
const ffServer = createStreamFileServer({
  getYtDlp: () => downloader.findYtDlp(),
  cacheDir: path.join(userData, 'stream-cache'),
});
const streamFilesInFlight = new Map(); // videoId -> Promise<string|null>
function resolveStreamFile(videoId) {
  if (!streamFilesInFlight.has(videoId)) {
    streamFilesInFlight.set(videoId, ffServer.ensureFile(videoId).catch(() => null));
  }
  return streamFilesInFlight.get(videoId);
}

protocol.registerSchemesAsPrivileged([
  { scheme: 'spotdl', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true } },
]);

// --- IPC ---
ipcMain.handle('suggest', (_e, input) => yt.getSuggestions(input));
ipcMain.handle('search', (_e, q, kind) => yt.searchMusic(q, kind));
ipcMain.handle('home', () => yt.getHomeShelves());
ipcMain.handle('explore', () => yt.getExploreShelves());

// Cache resolved stream URLs and buffers. entry carries googlevideo URL.
const streamUrlCache = new Map();
const bufferCache = new Map(); // videoId -> Buffer
const bufferOrder = [];        // LRU tracker
const MAX_BUFFERED = 5;        // Keep max 5 tracks in RAM
const STREAM_TTL = 30 * 60 * 1000;
const MAX_STREAM_URLS = 200;   // cap resolved-URL cache (unbounded otherwise)

function addStreamUrl(id, entry) {
  streamUrlCache.set(id, entry);
  while (streamUrlCache.size > MAX_STREAM_URLS) {
    const oldest = streamUrlCache.keys().next().value;
    streamUrlCache.delete(oldest);
  }
}

function addToBuffer(id, buf) {
  if (bufferCache.has(id)) return;
  if (bufferOrder.length >= MAX_BUFFERED) {
    const oldest = bufferOrder.shift();
    bufferCache.delete(oldest);
  }
  bufferCache.set(id, buf);
  bufferOrder.push(id);
}

ipcMain.handle('stream', async (_e, videoId, opts) => {
  try {
    // Wait for relay server to be ready if it's still starting
    if (relayPort === 0) {
      for (let i = 0; i < 20; i++) {
        if (relayPort !== 0) break;
        await new Promise(r => setTimeout(r, 100));
      }
    }
    if (relayPort === 0) {
      return { ok: false, error: 'audio relay tidak siap' };
    }
    // Offline-first: bila file penuh sudah terunduh, layani langsung tanpa jaringan.
    const localFp = ffServer.peekFile ? ffServer.peekFile(videoId) : null;
    if (localFp && fs.existsSync(localFp)) {
      return { ok: true, url: `http://127.0.0.1:${relayPort}/f/${videoId}`, local: true };
    }
    let entry = streamUrlCache.get(videoId);
    if (opts?.force) { streamUrlCache.delete(videoId); entry = null; }
    else if (entry && Date.now() - entry.at > STREAM_TTL) { streamUrlCache.delete(videoId); entry = null; }
    if (!entry) {
      entry = { ...(await yt.getAudio(videoId)), at: Date.now() };
      addStreamUrl(videoId, entry);
    }
    // siapkan cadangan file penuh di latar (tidak memblokir IPC) → otomatis tersedia offline.
    resolveStreamFile(videoId).catch(() => {});
    return { ok: true, ...entry, url: `http://127.0.0.1:${relayPort}/f/${videoId}` };
  } catch (e) {
    try { fs.appendFileSync(path.join(userData, 'stream-error.log'), `[${new Date().toISOString()}] ${videoId}\n${e?.stack || e}\n\n`); } catch {}
    return { ok: false, error: `stream: ${String(e?.message || e).slice(0, 160)}` };
  }
});

ipcMain.handle('upnext', (_e, videoId) => yt.getUpNext(videoId));
ipcMain.handle('album', (_e, id) => yt.getCollection('album', id));
ipcMain.handle('playlist', (_e, id) => yt.getCollection('playlist', id));
ipcMain.handle('artist', (_e, id) => yt.getArtist(id));
ipcMain.handle('lyrics', (_e, videoId) => yt.getYTLyrics(videoId));
ipcMain.handle('importPlaylist', (_e, text) => importSpotifyPlaylist(text, (q) => yt.searchSongs(q)));
ipcMain.handle('downloads', () => downloader.list());
ipcMain.handle('download', async (_e, song) => {
  try { return { ok: true, entry: await downloader.download(song) }; }
  catch (e) { return { ok: false, error: String(e?.message || e) }; }
});
ipcMain.handle('versions', () => ({ electron: process.versions.electron, node: process.versions.node }));
ipcMain.handle('offline', () => getOfflineTracks());
ipcMain.handle('offlineReady', () => (ffServer.list ? ffServer.list() : []));

// Persist ukuran & posisi jendela (parity: ingat layout antar sesi).
function loadWindowState() {
  try {
    const s = JSON.parse(fs.readFileSync(path.join(userData, 'window.json'), 'utf8'));
    if (s && Number.isFinite(s.width) && Number.isFinite(s.height)) return s;
  } catch {}
  return null;
}
function saveWindowState(win) {
  try {
    if (win.isDestroyed() || win.isMinimized() || win.isFullScreen()) return;
    const b = win.getBounds();
    fs.writeFileSync(path.join(userData, 'window.json'), JSON.stringify({ width: b.width, height: b.height, x: b.x, y: b.y }));
  } catch {}
}

function createWindow() {
  const s = loadWindowState();
  const win = new BrowserWindow({
    width: s ? s.width : 1280,
    height: s ? s.height : 600,
    x: s && Number.isFinite(s.x) ? s.x : undefined,
    y: s && Number.isFinite(s.y) ? s.y : undefined,
    minWidth: 900,
    minHeight: 500,
    title: 'Spotifree',
    backgroundColor: '#121212',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.on('close', () => { try { saveWindowState(win); } catch {} });
  win.removeMenu();
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
  return win;
}

// Local HTTP relay for audio. Chromium's FFmpeg demuxer rejects custom
// schemes, so we serve googlevideo bytes over loopback HTTP with range support.
// If the upstream URL signature fails for a specific range request (common with
// IOS client), we download the full stream once and serve from buffer.
const http = require('node:http');
let relayPort = 0;

// Batasi durasi fetch upstream agar stall/kesalahan tak menggantung request relay
// tanpa batas; tiap chunk lagu difetch dalam jendela waktu.
const RELAY_FETCH_TIMEOUT = 15000;
async function fetchTimeout(url, init) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), RELAY_FETCH_TIMEOUT);
  try { return await fetch(url, { ...init, signal: ctrl.signal }); }
  finally { clearTimeout(t); }
}

// Bundled offline audio (ui/assets/audio) — original synth tracks shipped with the app.
const OFFLINE_AUDIO_DIR = path.join(__dirname, 'ui', 'assets', 'audio');
const OFFLINE_META = [
  { id: 'off_neon_horizon', title: 'Neon Horizon', file: 'neon-horizon.wav', artist: 'Spotifree Original' },
  { id: 'off_midnight_drive', title: 'Midnight Drive', file: 'midnight-drive.wav', artist: 'Spotifree Original' },
  { id: 'off_glass_garden', title: 'Glass Garden', file: 'glass-garden.wav', artist: 'Spotifree Original' },
  { id: 'off_ember', title: 'Ember', file: 'ember.wav', artist: 'Spotifree Original' },
  { id: 'off_crystal_falls', title: 'Crystal Falls', file: 'crystal-falls.wav', artist: 'Spotifree Original' },
  { id: 'off_slow_motion', title: 'Slow Motion', file: 'slow-motion.wav', artist: 'Spotifree Original' },
  { id: 'off_paper_moon', title: 'Paper Moon', file: 'paper-moon.wav', artist: 'Spotifree Original' },
  { id: 'off_tidal', title: 'Tidal', file: 'tidal.wav', artist: 'Spotifree Original' },
];
function getOfflineTracks() {
  if (!relayPort) return [];
  const out = [];
  for (const meta of OFFLINE_META) {
    const file = meta.file || (meta.id.replace(/^off_/, '') + '.wav');
    if (!fs.existsSync(path.join(OFFLINE_AUDIO_DIR, file))) continue;
    const src = `http://127.0.0.1:${relayPort}/a/${file}`;
    out.push({ ...meta, duration: 0, thumb: '', src, url: src });
  }
  return out;
}

function startRelay() {
  const server = http.createServer(async (req, res) => {
    try {
      const m = /^\/f\/([^/?#]+)/.exec(req.url || '');
      if (!m) {
        // bundled offline audio (ui/assets/audio)
        const am = /^\/a\/([^/?#]+)/.exec(req.url || '');
        if (!am) { res.writeHead(404); return res.end('not found'); }
        const name = decodeURIComponent(am[1]);
        const file = path.join(OFFLINE_AUDIO_DIR, name);
        if (!file.startsWith(OFFLINE_AUDIO_DIR + path.sep) || !fs.existsSync(file)) { res.writeHead(404); return res.end('missing'); }
        const buf = fs.readFileSync(file);
        res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': buf.length, 'Access-Control-Allow-Origin': '*' });
        return res.end(buf);
      }
      const videoId = decodeURIComponent(m[1]);

      // Cadangan full-durasi: jika file yt-dlp tersedia (atau dapat dibuat dalam
      // File yt-dlp dibuat di latar oleh IPC 'stream'; di sini JANGAN menunggu —
      // menunggu di jalur range membuat playback tertunda. Pakai bila sudah ada.
      try {
        if (ffServer.serve(res, videoId, req.headers['range'])) return;
      } catch {}

      const entry = streamUrlCache.get(videoId);
      if (!entry) { res.writeHead(404); return res.end('no stream cached'); }

      // 1. Serve from buffer if available
      const buf = bufferCache.get(videoId);
      if (buf) {
        const range = req.headers['range'];
        if (range) {
          const rm = /bytes=(\d+)-(\d*)/.exec(range);
          let from = rm ? Number(rm[1]) : 0;
          let to = rm && rm[2] ? Number(rm[2]) : buf.length - 1;
          if (!Number.isFinite(from) || from < 0) from = 0;
          if (!Number.isFinite(to) || to < from) to = buf.length - 1;
          to = Math.min(to, buf.length - 1);
          if (from >= buf.length) { res.writeHead(416); return res.end(); }
          const slice = buf.subarray(from, to + 1);
          res.writeHead(206, {
            'Content-Type': entry.mime || 'audio/mp4',
            'Accept-Ranges': 'bytes',
            'Content-Range': `bytes ${from}-${to}/${buf.length}`,
            'Content-Length': slice.length,
            'Access-Control-Allow-Origin': '*',
          });
          return res.end(slice);
        }
        res.writeHead(200, { 'Content-Type': entry.mime || 'audio/mp4', 'Content-Length': buf.length, 'Access-Control-Allow-Origin': '*' });
        return res.end(buf);
      }

      // 2. Proxy-serve with safe clamped range (1 MB chunk)
      const want = req.headers['range'] || 'bytes=0-';
      const rm = /bytes=(\d+)-(\d*)/.exec(want);
      let from = rm ? Number(rm[1]) : 0;
      if (!Number.isFinite(from) || from < 0) from = 0;
      const CHUNK = 1024 * 1024;
      const chunk = rm && rm[2] ? Number(rm[2]) - from + 1 : CHUNK;
      const to = from + Math.min(Math.max(chunk, 1), CHUNK) - 1;

      let upstream;
      try {
        upstream = await fetchTimeout(entry.url, { headers: { Range: `bytes=${from}-${to}` } });
      } catch {
        res.writeHead(502); return res.end('upstream unreachable');
      }

      // 3. Fallback: jika range ditolak upstream (403/410).
      if (!upstream.ok && (upstream.status === 403 || upstream.status === 410)) {
        // (a) coba sekali dengan jendela kecil — sebagian 403 hanya utk rentang lebar.
        const smallTo = Math.min(from + 65535, to);
        if (smallTo > from) {
          try {
            const small = await fetchTimeout(entry.url, { headers: { Range: `bytes=${from}-${smallTo}` } });
            if (small.ok) {
              const sbody = Buffer.from(await small.arrayBuffer());
              const scr = small.headers.get('content-range');
              const sStart = Number(scr?.match(/bytes (\d+)-\d+\//)?.[1]);
              const stotal = scr?.match(/\/(\d+)/)?.[1] || '*';
              const sfrom = Number.isFinite(sStart) ? sStart : from;
              res.writeHead(206, {
                'Content-Type': entry.mime || 'audio/mp4',
                'Accept-Ranges': 'bytes',
                'Content-Length': String(sbody.byteLength),
                'Content-Range': `bytes ${sfrom}-${sfrom + sbody.byteLength - 1}/${stotal}`,
                'Access-Control-Allow-Origin': '*',
              });
              return res.end(sbody);
            }
          } catch {}
        }
        // (b) unduh penuh sekali & simpan ke buffer utk request berikut.
        const full = await fetchTimeout(entry.url, { headers: { Range: 'bytes=0-' } });
        if (full.ok) {
          const b = Buffer.from(await full.arrayBuffer());
          addToBuffer(videoId, b);
          if (from >= b.length) { res.writeHead(416); return res.end(); }
          const slice = b.subarray(from, Math.min(from + CHUNK, b.length));
          res.writeHead(206, {
            'Content-Type': entry.mime || 'audio/mp4',
            'Accept-Ranges': 'bytes',
            'Content-Range': `bytes ${from}-${from + slice.length - 1}/${b.length}`,
            'Content-Length': String(slice.length),
            'Access-Control-Allow-Origin': '*',
          });
          return res.end(slice);
        }
        // Jangan hapus cache: kegagalan transien tak boleh merusak track permanen.
        res.writeHead(502); return res.end('upstream ' + upstream.status);
      }

      if (!upstream.ok) { res.writeHead(502); return res.end('upstream ' + upstream.status); }

      const cr = upstream.headers.get('content-range');

      // Upstream mengabaikan Range (200 penuh) -> simpan utuh ke buffer sekali,
      // lalu layani dari buffer agar request range berikut konsisten.
      if (upstream.status === 200 || !cr) {
        const b = Buffer.from(await upstream.arrayBuffer());
        addToBuffer(videoId, b);
        if (from >= b.length) { res.writeHead(416); return res.end(); }
        const slice = b.subarray(from, Math.min(from + CHUNK, b.length));
        res.writeHead(206, {
          'Content-Type': entry.mime || 'audio/mp4',
          'Accept-Ranges': 'bytes',
          'Content-Range': `bytes ${from}-${from + slice.length - 1}/${b.length}`,
          'Content-Length': String(slice.length),
          'Access-Control-Allow-Origin': '*',
        });
        return res.end(slice);
      }

      // 206 parsial dari upstream — hormati offset aktual yang diberikan.
      const actualStart = Number(cr.match(/bytes (\d+)-\d+\//)?.[1]);
      const total = cr.match(/\/(\d+)/)?.[1] || '*';
      const start = Number.isFinite(actualStart) ? actualStart : from;
      const body = Buffer.from(await upstream.arrayBuffer());
      res.writeHead(206, {
        'Content-Type': entry.mime || 'audio/mp4',
        'Accept-Ranges': 'bytes',
        'Content-Length': String(body.byteLength),
        'Content-Range': `bytes ${start}-${start + body.byteLength - 1}/${total}`,
        'Access-Control-Allow-Origin': '*',
      });
      res.end(body);
    } catch (e) {
      try { fs.appendFileSync(path.join(userData, 'stream-error.log'), `[${new Date().toISOString()}] relay ${req.url}\n${e?.stack || e}\n\n`); } catch {}
      if (!res.headersSent) res.writeHead(500);
      res.end(String(e?.message || e));
    }
  });
  server.listen(0, '127.0.0.1', () => { relayPort = server.address().port; });
  return server;
}
let relayServer = null;

app.whenReady().then(() => {
  relayServer = startRelay();

  protocol.handle('spotdl', (req) => {
    try {
      const u = new URL(req.url);
      if (u.host !== 'f') return new Response('not found', { status: 404 });
      const rel = decodeURIComponent(u.pathname.replace(/^\//, ''));
      const downloadsDir = path.join(userData, 'downloads');
      const file = path.join(downloadsDir, rel);
      if (!file.startsWith(downloadsDir + path.sep)) return new Response('forbidden', { status: 403 });
      if (!fs.existsSync(file)) return new Response('missing', { status: 404 });
      return net.fetch(pathToFileURL(file).toString());
    } catch { return new Response('error', { status: 500 }); }
  });

  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (relayServer) relayServer.close(); if (process.platform !== 'darwin') app.quit(); });
