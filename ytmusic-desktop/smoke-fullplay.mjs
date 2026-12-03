// smoke-fullplay.mjs — buktikan lagu bisa diputar hingga durasi penuh pada level
// stream: URL hasil getAudio (seleksi full-capable) di-walk byte-range 0..EOF,
// persis konsumsi progresif Chromium + fallback jendela kecil ala relay main.js.
// Exit 0 hanya jika seluruh byte total terbaca (reachedEnd).
//
// Usage: node smoke-fullplay.mjs [videoId]
import { createClient } from './lib/ytmusic.js';
import os from 'os';
import path from 'path';

const CHUNK = 1024 * 1024;
const SMALL = 65536;

const id = process.argv[2] || 'Kx7B-XvmFtE';
const cache = path.join(os.tmpdir(), 'yt-cache-' + Date.now());
const c = createClient(cache);

let entry;
try {
  entry = await c.getAudio(id);
} catch (e) {
  console.log('ERR getAudio:', String(e.message || e).slice(0, 200));
  process.exit(2);
}
console.log('selected client', entry.client, '| mime', entry.mime, '| host', entry.host);

let off = 0, total = null, maxGot = 0, guard = 0;
async function fetchRange(f, t) {
  const r = await fetch(entry.url, { headers: { Range: `bytes=${f}-${t}` } });
  if (!r.ok) return { status: r.status };
  const buf = Buffer.from(await r.arrayBuffer());
  const m = (r.headers.get('content-range') || '').match(/\/(\d+)/);
  if (m && !total) total = Number(m[1]);
  return { status: r.status, buf };
}

while (true) {
  if (++guard > 200000) break;
  const to = off + CHUNK - 1;
  let r = await fetchRange(off, to);
  if ((r.status === 403 || r.status === 410) && to - off + 1 > SMALL) {
    r = await fetchRange(off, Math.min(off + SMALL - 1, to));
  }
  if ((r.status !== 200 && r.status !== 206) || !r.buf) {
    console.log('stop http', r.status, 'at offset', off);
    break;
  }
  const got = r.buf.byteLength;
  maxGot = Math.max(maxGot, off + got);
  if (got === 0) break;
  off += got;
  if (total && off >= total) break;
}

const reachedEnd = !!total && maxGot >= total;
console.log(JSON.stringify({ id, total, served: off, maxGot, reachedEnd }));
process.exit(reachedEnd ? 0 : 1);
