// lib/downloader.js — download music with yt-dlp (or direct-stream fallback).
// yt-dlp is preferred; if it is not found on PATH we try to fetch the portable exe
// once into userData/bin, and otherwise fall back to saving the stream URL we already
// get from youtubei.js. A JSON index under downloads/ tracks saved songs.

const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const { pipeline } = require('stream/promises');
const { Readable } = require('stream');

const YTDLP_URL = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe';

// Validasi struktur PE (MZ + e_lfanew → "PE\0\0"). Cek awal MZ+ukuran saja
// tidak cukup: cegah file non-PE/asing dipakai selamanya.
function isPe(buf) {
  try {
    const off = buf.readUInt32LE(0x3C);
    return buf.length > off + 4 && buf[off] === 0x50 && buf[off + 1] === 0x45
      && buf[off + 2] === 0 && buf[off + 3] === 0;
  } catch { return false; }
}

function createDownloader({ baseDir, getStream }) {
  const dir = baseDir;
  const bin = path.join(dir, 'bin');
  const dl = path.join(dir, 'downloads');
  const indexFile = path.join(dl, 'index.json');
  fs.mkdirSync(dl, { recursive: true });
  fs.mkdirSync(bin, { recursive: true });
  const localYtDlp = path.join(bin, 'yt-dlp.exe');
  let ytDlp = null;

  function loadIndex() {
    try { return JSON.parse(fs.readFileSync(indexFile, 'utf8')); } catch { return []; }
  }
  function saveIndex(list) {
    try { fs.writeFileSync(indexFile, JSON.stringify(list)); } catch {}
  }

  async function findYtDlp() {
    if (ytDlp) return ytDlp;
    if (fs.existsSync(localYtDlp)) { ytDlp = localYtDlp; return ytDlp; }
    // search PATH (Windows)
    await new Promise((resolve) => {
      execFile('where', ['yt-dlp'], { windowsHide: true }, (err, stdout) => {
        if (!err && stdout) { ytDlp = stdout.split('\n')[0].trim() || null; }
        resolve();
      });
    });
    if (ytDlp) return ytDlp;
    // fetch portable binary (one-time)
    try {
      const res = await fetch(YTDLP_URL);
      if (res.ok) {
        const buf = Buffer.from(await res.arrayBuffer());
        // validasi PE/MZ + struktur PE — cegah exe korup/asing dipakai selamanya
        const valid = buf.length > 1_000_000 && buf.length < 300_000_000
          && buf[0] === 0x4D && buf[1] === 0x5A && isPe(buf);
        if (!valid) { fs.rmSync(localYtDlp, { force: true }); return null; }
        fs.writeFileSync(localYtDlp, buf);
        ytDlp = localYtDlp;
      }
    } catch { try { fs.rmSync(localYtDlp, { force: true }); } catch {} }
    return ytDlp;
  }

  function runYtDlp(url, outBase) {
    return new Promise((resolve, reject) => {
      const args = ['-f', 'bestaudio', '-x', '--audio-format', 'm4a', '--audio-quality', '0', '--no-playlist', '-o', `${outBase}.%(ext)s`, '--no-warnings', '--no-progress', url];
      execFile(ytDlp, args, { windowsHide: true, timeout: 180000, maxBuffer: 8 * 1024 * 1024 }, (err) => {
        if (err) return reject(err);
        // find produced file — exact .m4a dulu, lalu <base>.<ext> apa pun kecuali berkas sementara.
        // Cocok harus tepat "<base>.<ext>" agar `abc` tak mengambil `abc-def.m4a`.
        const dir = path.dirname(outBase), base = path.basename(outBase);
        const BAD_EXT = /\.(part|ytdl|temp|tmp)$/i;
        let f = null, alt = null;
        for (const name of fs.readdirSync(dir)) {
          if (!name.startsWith(base + '.') || BAD_EXT.test(name)) continue;
          const fp = path.join(dir, name);
          if (name === base + '.m4a') { f = fp; break; }
          if (!alt) alt = fp; // ambil yang pertama, bukan yang terakhir
        }
        resolve(f || alt);
      });
    });
  }

  async function downloadDirect(videoId, outBase) {
    const info = await getStream(videoId);
    if (!info?.url) throw new Error('no stream url');
    const res = await fetch(info.url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    if (!res.body) throw new Error('no body');
    const out = `${outBase}.m4a`;
    try {
      // pipeline menolak bila koneksi terputus (premature close) — mencegah
      // file parsial dianggap unduhan sukses.
      await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(out));
    } catch (e) {
      try { fs.rmSync(out, { force: true }); } catch {}
      throw new Error('stream terputus: ' + String(e?.message || e).slice(0, 120));
    }
    return out;
  }

  async function download(song) {
    let safe = String(song.id).replace(/[^a-zA-Z0-9_-]/g, '');
    if (!safe) safe = 'track_' + Date.now();
    const outBase = path.join(dl, `${safe}`);
    const yt = await findYtDlp();
    let file;
    if (yt) {
      try {
        file = await runYtDlp(`https://www.youtube.com/watch?v=${safe}`, outBase);
      } catch { file = null; }
    }
    if (!file) file = await downloadDirect(song.id, outBase);
    if (!file || !fs.existsSync(file)) throw new Error('download produced no file');

    const list = loadIndex().filter((e) => e.id !== song.id);
    const entry = {
      id: song.id, title: song.title || song.id, artist: song.artist || '',
      album: song.album, duration: song.duration, thumb: song.thumb,
      file, url: `spotdl://f/${encodeURIComponent(path.basename(file))}`,
      added: Date.now(),
    };
    list.unshift(entry);
    saveIndex(list);
    return entry;
  }

  return { download, list: loadIndex, findYtDlp };
}

module.exports = { createDownloader };
