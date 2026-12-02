// ytmusic-desktop — Electron main process (thin shell).
// YouTube Music logic lives in lib/ytmusic.js; downloads use lib/downloader.js (yt-dlp).
const { app, BrowserWindow, ipcMain, protocol, net } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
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
  // ytstream relays the raw googlevideo URL with bounded byte ranges, because
  // YouTube edges reject the unbounded Range (bytes=0-) Chromium's media loader sends.
  { scheme: 'ytstream', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true } },
]);

// --- IPC ---
ipcMain.handle('suggest', (_e, input) => yt.getSuggestions(input));
ipcMain.handle('search', (_e, q, kind) => yt.searchMusic(q, kind));
ipcMain.handle('home', () => yt.getHomeShelves());
ipcMain.handle('explore', () => yt.getExploreShelves());
// Cache resolved stream URLs so ytstream:// protocol can relay them without
// re-resolving on every media-range request (media loader issues many).
const streamUrlCache = new Map();
ipcMain.handle('stream', async (_e, videoId) => {
  let entry = streamUrlCache.get(videoId);
  if (!entry) {
    entry = await yt.getAudio(videoId);
    streamUrlCache.set(videoId, entry);
  }
  return { ...entry, url: `ytstream://f/${videoId}` };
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
    title: 'Spotifree YT Music',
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

app.whenReady().then(() => {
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

  // ytstream:// relays the upstream googlevideo URL, but converts the media
  // loader's unbounded Range (bytes=0-) into a bounded byte range, which YouTube
  // edges accept. Without this, <audio> gets HTTP 403 and playback fails.
  protocol.handle('ytstream', async (req) => {
    try {
      const u = new URL(req.url);
      if (u.host !== 'f') return new Response('not found', { status: 404 });
      const videoId = decodeURIComponent(u.pathname.replace(/^\//, ''));
      const entry = streamUrlCache.get(videoId);
      if (!entry) return new Response('no stream cached', { status: 404 });

      // Parse the media loader's Range header; default to 0- if absent.
      const want = req.headers.get('range') || 'bytes=0-';
      const m = /bytes=(\d+)-(\d*)/.exec(want);
      let from = m ? Number(m[1]) : 0;
      if (!Number.isFinite(from) || from < 0) from = 0;
      // Ask upstream for a bounded chunk (fall back to a generous ~4 MB chunk
      // when the loader only gives an open-ended range). The media loader will
      // issue the next range once it sees a valid Content-Range.
      const chunk = m && m[2] ? Number(m[2]) - from + 1 : 4 * 1024 * 1024;
      const to = from + Math.min(Math.max(chunk, 1), 16 * 1024 * 1024) - 1;

      const upstream = await fetch(entry.url, { headers: { Range: `bytes=${from}-${to}` } });
      if (!upstream.ok) return new Response('upstream ' + upstream.status, { status: 502 });
      const body = await upstream.arrayBuffer();
      const total = upstream.headers.get('content-range')?.match(/\/(\d+)/)?.[1] || '*';

      const headers = {
        'Content-Type': entry.mime || 'audio/mp4',
        'Accept-Ranges': 'bytes',
        'Content-Length': String(body.byteLength),
        'Content-Range': `bytes ${from}-${from + body.byteLength - 1}/${total}`,
      };
      return new Response(body, { status: 206, headers });
    } catch (e) {
      return new Response(String(e?.message || e), { status: 500 });
    }
  });

  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
