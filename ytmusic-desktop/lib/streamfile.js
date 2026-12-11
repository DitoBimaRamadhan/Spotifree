// lib/streamfile.js — jamin pemutaran penuh durasi.
// Jalur googlevideo langsung (getStreamingData) hanya mengotorisasi ±1MB per URL,
// sehingga lagu terpotong. Di sini yt-dlp mengunduh berkas audio utuh sekali, lalu
// relay melayani byte-range dari file lokal — full durasi terjamin.
//
// API: createStreamFileServer({ getYtDlp, cacheDir, maxFiles })
//   .ensureFile(videoId) -> Promise<string|null>   path file m4a lengkap
//   .serve(res, videoId, rangeHeader) -> Promise<boolean>  true bila file terlayani
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

function contentTypeFor(filePath) {
  const e = path.extname(filePath).toLowerCase();
  if (e === '.webm') return 'audio/webm';
  if (e === '.opus' || e === '.ogg') return 'audio/ogg';
  return 'audio/mp4';
}

// Layani byte-range dari file lokal (murni, dapat diuji tanpa yt-dlp).
function serveFromFile(res, filePath, rangeHeader) {
  if (!filePath || !fs.existsSync(filePath)) return false;
  const size = fs.statSync(filePath).size;
  let from = 0, to = size - 1, status = 200;
  if (rangeHeader) {
    const m = /bytes=(\d+)-(\d*)/.exec(rangeHeader);
    if (m) {
      from = m[1] ? Number(m[1]) : 0;
      to = m[2] ? Number(m[2]) : size - 1;
      if (!Number.isFinite(from) || from < 0) from = 0;
      if (!Number.isFinite(to) || to < from) to = size - 1;
      to = Math.min(to, size - 1);
      status = from > 0 || to < size - 1 ? 206 : 200;
      if (from >= size) { res.writeHead(416); res.end(); return true; }
    }
  }
  const len = to - from + 1;
  const headers = {
    'Content-Type': contentTypeFor(filePath),
    'Accept-Ranges': 'bytes',
    'Access-Control-Allow-Origin': '*',
    'Content-Length': String(len),
  };
  if (status === 206) headers['Content-Range'] = `bytes ${from}-${to}/${size}`;
  res.writeHead(status, headers);
  const stream = fs.createReadStream(filePath, { start: from, end: to });
  stream.on('error', () => { try { res.destroy(); } catch {} });
  stream.pipe(res);
  return true;
}

function createStreamFileServer({ getYtDlp, cacheDir, maxFiles = 40 }) {
  fs.mkdirSync(cacheDir, { recursive: true });
  const known = new Map(); // videoId -> path
  const order = [];

  function safeId(id) {
    const s = String(id || '').replace(/[^a-zA-Z0-9_-]/g, '');
    return s || 'track_' + Date.now();
  }

  function pin(videoId, p) {
    const at = order.indexOf(videoId);
    if (known.has(videoId) && at >= 0) order.splice(at, 1);
    else if (order.length >= maxFiles) {
      const oldest = order.shift();
      const op = known.get(oldest);
      if (op) {
        known.delete(oldest);
        // File mungkin masih dibaca (Windows: EBUSY) — jangan sampai menggagalkan pin.
        try { fs.rmSync(op, { force: true }); } catch {}
      }
    }
    known.set(videoId, p);
    order.push(videoId);
  }

  async function ensureFile(videoId) {
    const cached = known.get(videoId);
    if (cached && fs.existsSync(cached)) return cached;
    const ytdlp = await getYtDlp();
    if (!ytdlp) return null;
    const outBase = path.join(cacheDir, safeId(videoId));
    const url = `https://www.youtube.com/watch?v=${safeId(videoId)}`;
    // Tanpa `-x` (butuh ffmpeg): simpan bestaudio apa adanya di kontainer asli.
    const args = [
      '-f', 'bestaudio',
      '-o', `${outBase}.%(ext)s`, '--no-playlist', '--no-warnings', '--no-progress', url,
    ];
    await new Promise((resolve, reject) => {
      execFile(ytdlp, args, { windowsHide: true, timeout: 180000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
        if (err) reject(new Error(String(stderr || err.message || err).slice(0, 300)));
        else resolve();
      });
    });
    // Abaikan berkas sementara yt-dlp (.part/.ytdl/.temp) — hanya ambil hasil final.
    const base = path.basename(outBase) + '.';
    const BAD_EXT = /\.(part|ytdl|temp|tmp)$/i;
    let file = null;
    for (const name of fs.readdirSync(cacheDir)) {
      if (!name.startsWith(base) || BAD_EXT.test(name)) continue;
      const fp = path.join(cacheDir, name);
      if (fs.statSync(fp).isFile()) { file = fp; break; }
    }
    if (!file || !fs.existsSync(file)) return null;
    pin(videoId, file);
    return file;
  }

  // Layani byte-range dari file lokal. Kembalikan true bila dikonsumsi.
  function serve(res, videoId, rangeHeader) {
    const file = known.get(videoId);
    if (!file || !fs.existsSync(file)) return false;
    return serveFromFile(res, file, rangeHeader);
  }
  function peekFile(videoId) {
    const f = known.get(videoId);
    return f && fs.existsSync(f) ? f : null;
  }
  function list() {
    return [...known.entries()].filter(([, f]) => f && fs.existsSync(f)).map(([id]) => id);
  }

  return { ensureFile, serve, peekFile, list };
}

module.exports = { createStreamFileServer, serveFromFile };
