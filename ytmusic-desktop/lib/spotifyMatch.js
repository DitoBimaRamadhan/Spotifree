// lib/spotifyMatch.js — pure title/artist/duration scoring for Spotify→YT mapping.
// Prefers the native Rust implementation (wasm) from `./rust-match` (embedded copy of
// rust/match-rs); falls back to this JS implementation when the crate/build is absent.

const VERSION_WORDS = ['remix', 'live', 'acoustic', 'instrumental', 'karaoke', 'cover', 'sped up', 'slowed', 'lofi', 'lo-fi', 'nightcore', 'remaster'];
const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
const core = (s) => norm(s.replace(/\s*[([].*?[)\]]/g, ' ').replace(/\s+-\s+.*$/, ''));
const words = (s) => new Set(s.split(' ').filter((w) => w.length > 0));
function overlap(a, b) {
  const A = words(a), B = words(b);
  if (!A.size || !B.size) return 0;
  let n = 0; for (const w of A) if (B.has(w)) n++;
  return n / Math.max(A.size, B.size);
}
const versionOf = (s) => VERSION_WORDS.filter((w) => norm(s).includes(w)).sort().join(',');
function scoreJS(want, got) {
  const title = core(want.title) === core(got.title) ? 1 : overlap(core(want.title), core(got.title));
  const gotArtists = norm(got.artist);
  const artist = want.artists.length ? (want.artists.some((a) => norm(a) && gotArtists.includes(norm(a))) ? 1 : 0) : 0.5;
  let length = 0.5;
  if (want.duration && got.duration) {
    const d = Math.abs(want.duration - got.duration);
    length = d <= 3 ? 1 : d <= 10 ? 0.7 : d <= 30 ? 0.3 : 0;
  }
  const version = versionOf(want.title) === versionOf(got.title) ? 0 : -0.25;
  return title * 0.5 + artist * 0.3 + length * 0.2 + version;
}
const MATCH_MIN = 0.55;

// Prefer native Rust score when available.
let score = scoreJS;
try {
  const native = require('./rust-match/index.cjs');
  if (typeof native.score === 'function') score = native.score;
} catch { /* crate not embedded — use JS fallback */ }

async function matchTrack(want, searchFn) {
  const q = `${want.title.replace(/\s*[([].*?[)\]]/g, '')} ${want.artists[0] ?? ''}`.trim();
  let songs = [];
  try { songs = await searchFn(q); } catch {
    await new Promise((r) => setTimeout(r, 400)); // jeda sesaat sebelum retry
    try { songs = await searchFn(q); } catch { return null; }
  }
  let best = null, bestScore = -1;
  for (const s of songs.slice(0, 8)) {
    const sc = score(want, s);
    if (sc > bestScore) { best = s; bestScore = sc; }
  }
  return best && bestScore >= MATCH_MIN ? best : null;
}

module.exports = { score, matchTrack, MATCH_MIN };
