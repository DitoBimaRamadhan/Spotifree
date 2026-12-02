// ytmusic-desktop — Electron main process (thin shell).
// YouTube Music logic lives in lib/ytmusic.js; downloads use lib/downloader.js (yt-dlp).
const { app, BrowserWindow, ipcMain, protocol, net } = require('electron');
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

const userData = app.getPath('userData');
const yt = createClient(path.join(userData, 'youtubei-cache'));
const downloader = createDownloader({
  baseDir: userData,
  getStream: (videoId) => yt.getAudio(videoId),
});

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
const STREAM_TTL = 30 * 60 * 1000;

ipcMain.handle('stream', async (_e, videoId) => {
  try {
    let entry = streamUrlCache.get(videoId);
    if (entry && Date.now() - entry.at > STREAM_TTL) { streamUrlCache.delete(videoId); entry = null; }
    if (!entry) {
      entry = { ...(await yt.getAudio(videoId)), at: Date.now() };
      streamUrlCache.set(videoId, entry);
    }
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

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 600,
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
  win.removeMenu();
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
}

// Local HTTP relay for audio. Chromium's FFmpeg demuxer rejects custom
// schemes, so we serve googlevideo bytes over loopback HTTP with range support.
// If the upstream URL signature fails for a specific range request (common with
// IOS client), we download the full stream once and serve from buffer.
const http = require('node:http');
let relayPort = 0;

function startRelay() {
  const server = http.createServer(async (req, res) => {
    try {
      const m = /^\/f\/([^/?#]+)/.exec(req.url || '');
      if (!m) { res.writeHead(404); return res.end('not found'); }
      const videoId = decodeURIComponent(m[1]);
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

      const upstream = await fetch(entry.url, { headers: { Range: `bytes=${from}-${to}` } });

      // 3. Fallback: if range rejected, download full file to buffer
      if (!upstream.ok && (upstream.status === 403 || upstream.status === 410)) {
        const full = await fetch(entry.url, { headers: { Range: 'bytes=0-' } });
        if (full.ok) {
          const b = Buffer.from(await full.arrayBuffer());
          bufferCache.set(videoId, b);
          // serve from the new buffer immediately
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
        streamUrlCache.delete(videoId);
        res.writeHead(502); return res.end('upstream ' + upstream.status);
      }

      if (!upstream.ok) { res.writeHead(502); return res.end('upstream ' + upstream.status); }
      const body = Buffer.from(await upstream.arrayBuffer());
      const total = upstream.headers.get('content-range')?.match(/\/(\d+)/)?.[1] || '*';
      res.writeHead(206, {
        'Content-Type': entry.mime || 'audio/mp4',
        'Accept-Ranges': 'bytes',
        'Content-Length': String(body.byteLength),
        'Content-Range': `bytes ${from}-${from + body.byteLength - 1}/${total}`,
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
