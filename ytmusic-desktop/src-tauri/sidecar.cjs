// src-tauri/sidecar.cjs — Node sidecar hosted by the Rust/Tauri backend.
// Wraps the existing lib/ logic (ytmusic, downloader, streamfile, spotifyImport)
// and the audio relay server, exposing a JSON-RPC-over-stdio interface.
// The Rust backend spawns this process and forwards Tauri commands to it.
'use strict';
const path = require('path');
const fs = require('fs');
const readline = require('readline');

// --- args: --userdata <dir> ---
const argv = process.argv.slice(2);
const udIdx = argv.indexOf('--userdata');
const userData = udIdx >= 0 && argv[udIdx + 1] ? argv[udIdx + 1] : path.join(process.env.APPDATA || process.cwd(), 'Spotifree');

// --- fetch header-limit patch (same as Electron main.js) ---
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

const { createClient } = require('../lib/ytmusic.js');
const { importSpotifyPlaylist } = require('../lib/spotifyImport.js');
const { createDownloader } = require('../lib/downloader.js');
const { createStreamFileServer } = require('../lib/streamfile.js');

const yt = createClient(path.join(userData, 'youtubei-cache'));
const downloader = createDownloader({ baseDir: userData, getStream: (v) => yt.getAudio(v) });
const ffServer = createStreamFileServer({ getYtDlp: () => downloader.findYtDlp(), cacheDir: path.join(userData, 'stream-cache') });

const streamFilesInFlight = new Map();
function resolveStreamFile(videoId) {
  if (!streamFilesInFlight.has(videoId)) {
    streamFilesInFlight.set(videoId, ffServer.ensureFile(videoId).catch(() => null));
  }
  return streamFilesInFlight.get(videoId);
}

// --- stream/resolve caches (mirrors main.js) ---
const streamUrlCache = new Map();
const bufferCache = new Map();
const bufferOrder = [];
const MAX_BUFFERED = 5;
const STREAM_TTL = 30 * 60 * 1000;
const MAX_STREAM_URLS = 200;
const RELAY_FETCH_TIMEOUT = 15000;

function addStreamUrl(id, entry) {
  streamUrlCache.set(id, entry);
  while (streamUrlCache.size > MAX_STREAM_URLS) streamUrlCache.delete(streamUrlCache.keys().next().value);
}
function addToBuffer(id, buf) {
  if (bufferCache.has(id)) return;
  if (bufferOrder.length >= MAX_BUFFERED) bufferCache.delete(bufferOrder.shift());
  bufferCache.set(id, buf);
  bufferOrder.push(id);
}
async function fetchTimeout(url, init) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), RELAY_FETCH_TIMEOUT);
  try { return await fetch(url, { ...init, signal: ctrl.signal }); }
  finally { clearTimeout(t); }
}

// --- offline audio ---
const OFFLINE_AUDIO_DIR = path.join(__dirname, '..', 'ui', 'assets', 'audio');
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

// --- HTTP relay audio server (from main.js) ---
const http = require('node:http');
let relayPort = 0;
function startRelay() {
  const server = http.createServer(async (req, res) => {
    try {
      const m = /^\/f\/([^/?#]+)/.exec(req.url || '');
      if (!m) {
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
      try {
        const fp = await Promise.race([resolveStreamFile(videoId), new Promise((r) => setTimeout(() => r(null), 20000))]);
        if (fp && fs.existsSync(fp) && ffServer.serve(res, videoId, req.headers['range'])) return;
      } catch {}
      const entry = streamUrlCache.get(videoId);
      if (!entry) { res.writeHead(404); return res.end('no stream cached'); }
      const buf = bufferCache.get(videoId);
      if (buf) {
        const range = req.headers['range'];
        if (range) {
          const rm = /bytes=(\d+)-(\d*)/.exec(range);
          const from = rm ? Number(rm[1]) : 0;
          const to = Math.min(rm && rm[2] ? Number(rm[2]) : buf.length - 1, buf.length - 1);
          if (from >= buf.length) { res.writeHead(416); return res.end(); }
          const slice = buf.subarray(from, to + 1);
          res.writeHead(206, { 'Content-Type': entry.mime || 'audio/mp4', 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${from}-${to}/${buf.length}`, 'Content-Length': slice.length, 'Access-Control-Allow-Origin': '*' });
          return res.end(slice);
        }
        res.writeHead(200, { 'Content-Type': entry.mime || 'audio/mp4', 'Content-Length': buf.length, 'Access-Control-Allow-Origin': '*' });
        return res.end(buf);
      }
      const want = req.headers['range'] || 'bytes=0-';
      const rm = /bytes=(\d+)-(\d*)/.exec(want);
      let from = rm ? Number(rm[1]) : 0;
      if (!Number.isFinite(from) || from < 0) from = 0;
      const CHUNK = 1024 * 1024;
      const chunk = rm && rm[2] ? Number(rm[2]) - from + 1 : CHUNK;
      const to = from + Math.min(Math.max(chunk, 1), CHUNK) - 1;
      let upstream;
      try { upstream = await fetchTimeout(entry.url, { headers: { Range: `bytes=${from}-${to}` } }); }
      catch { res.writeHead(502); return res.end('upstream unreachable'); }
      if (!upstream.ok && (upstream.status === 403 || upstream.status === 410)) {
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
              res.writeHead(206, { 'Content-Type': entry.mime || 'audio/mp4', 'Accept-Ranges': 'bytes', 'Content-Length': String(sbody.byteLength), 'Content-Range': `bytes ${sfrom}-${sfrom + sbody.byteLength - 1}/${stotal}`, 'Access-Control-Allow-Origin': '*' });
              return res.end(sbody);
            }
          } catch {}
        }
        const full = await fetchTimeout(entry.url, { headers: { Range: 'bytes=0-' } });
        if (full.ok) {
          const b = Buffer.from(await full.arrayBuffer());
          addToBuffer(videoId, b);
          if (from >= b.length) { res.writeHead(416); return res.end(); }
          const slice = b.subarray(from, Math.min(from + CHUNK, b.length));
          res.writeHead(206, { 'Content-Type': entry.mime || 'audio/mp4', 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${from}-${from + slice.length - 1}/${b.length}`, 'Content-Length': String(slice.length), 'Access-Control-Allow-Origin': '*' });
          return res.end(slice);
        }
        res.writeHead(502); return res.end('upstream ' + upstream.status);
      }
      if (!upstream.ok) { res.writeHead(502); return res.end('upstream ' + upstream.status); }
      const cr = upstream.headers.get('content-range');
      if (upstream.status === 200 || !cr) {
        const b = Buffer.from(await upstream.arrayBuffer());
        addToBuffer(videoId, b);
        if (from >= b.length) { res.writeHead(416); return res.end(); }
        const slice = b.subarray(from, Math.min(from + CHUNK, b.length));
        res.writeHead(206, { 'Content-Type': entry.mime || 'audio/mp4', 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${from}-${from + slice.length - 1}/${b.length}`, 'Content-Length': String(slice.length), 'Access-Control-Allow-Origin': '*' });
        return res.end(slice);
      }
      const actualStart = Number(cr.match(/bytes (\d+)-\d+\//)?.[1]);
      const total = cr.match(/\/(\d+)/)?.[1] || '*';
      const start = Number.isFinite(actualStart) ? actualStart : from;
      const body = Buffer.from(await upstream.arrayBuffer());
      res.writeHead(206, { 'Content-Type': entry.mime || 'audio/mp4', 'Accept-Ranges': 'bytes', 'Content-Length': String(body.byteLength), 'Content-Range': `bytes ${start}-${start + body.byteLength - 1}/${total}`, 'Access-Control-Allow-Origin': '*' });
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
startRelay();

// --- JSON-RPC over stdio ---
async function handle(method, params) {
  switch (method) {
    case 'suggest': return yt.getSuggestions(params[0]);
    case 'search': return yt.searchMusic(params[0], params[1]);
    case 'home': return yt.getHomeShelves();
    case 'explore': return yt.getExploreShelves();
    case 'stream': {
      const videoId = params[0]; const opts = params[1] || {};
      let entry = streamUrlCache.get(videoId);
      if (opts.force) { streamUrlCache.delete(videoId); entry = null; }
      else if (entry && Date.now() - entry.at > STREAM_TTL) { streamUrlCache.delete(videoId); entry = null; }
      if (!entry) { entry = { ...(await yt.getAudio(videoId)), at: Date.now() }; addStreamUrl(videoId, entry); }
      resolveStreamFile(videoId).catch(() => {});
      return { ok: true, ...entry, url: `http://127.0.0.1:${relayPort}/f/${videoId}` };
    }
    case 'upnext': return yt.getUpNext(params[0]);
    case 'album': return yt.getCollection('album', params[0]);
    case 'playlist': return yt.getCollection('playlist', params[0]);
    case 'artist': return yt.getArtist(params[0]);
    case 'lyrics': return yt.getYTLyrics(params[0]);
    case 'importPlaylist': return importSpotifyPlaylist(params[0], (q) => yt.searchSongs(q));
    case 'download': {
      try { return { ok: true, entry: await downloader.download(params[0]) }; }
      catch (e) { return { ok: false, error: String(e?.message || e) }; }
    }
    case 'downloads': return downloader.list();
    case 'versions': return { node: process.versions.node, platform: process.platform };
    case 'offline': return getOfflineTracks();
    default: throw new Error('unknown method: ' + method);
  }
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', async (line) => {
  let msg; try { msg = JSON.parse(line); } catch { return; }
  try {
    const result = await handle(msg.method, msg.params || []);
    process.stdout.write(JSON.stringify({ id: msg.id, result }) + '\n');
  } catch (e) {
    process.stdout.write(JSON.stringify({ id: msg.id, error: String(e?.message || e) }) + '\n');
  }
});
process.stdout.on('error', () => {});
console.error(`[sidecar] ready userData=${userData}`);
