// lib/spotifyImport.js — import a Spotify playlist/album and map it to YouTube Music songs.
// Port of zyx's src/music/spotifyImport.ts (embed page + api paging + title/artist/duration scoring).

const DESKTOP_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

function parseRef(text) {
  const m = text.match(/(?:open\.spotify\.com\/(?:intl-[a-z-]+\/)?|spotify:)(playlist|album)[/:]([A-Za-z0-9]{10,40})/i);
  return m ? { kind: m[1].toLowerCase(), id: m[2] } : null;
}

async function resolveLink(text) {
  const direct = parseRef(text);
  if (direct) return direct;
  const url = text.match(/https?:\/\/\S+/)?.[0];
  if (!url || !/spotify/i.test(url)) return null;
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA } });
    return parseRef(res.url) ?? parseRef(await res.text());
  } catch { return null; }
}

function splitArtists(s) {
  return typeof s === 'string' ? s.split(/,\s*|\s*&\s*|\s+feat\.?\s+/i).map((a) => a.trim()).filter(Boolean) : [];
}

function walk(v, visit, depth = 0) {
  if (depth > 40 || v == null || typeof v !== 'object') return;
  if (Array.isArray(v)) { for (const x of v) walk(x, visit, depth + 1); return; }
  visit(v);
  for (const x of Object.values(v)) walk(x, visit, depth + 1);
}

function fromEmbed(json, kind, id) {
  let entity = null, token;
  walk(json, (o) => {
    if (!entity && Array.isArray(o.trackList) && typeof (o.name ?? o.title) === 'string') entity = o;
    if (!token && typeof o.accessToken === 'string') token = o.accessToken;
  });
  if (!entity) return null;
  const tracks = [];
  for (const t of entity.trackList) {
    const title = typeof t.title === 'string' ? t.title : '';
    if (!title) continue;
    const dur = typeof t.duration === 'number' ? t.duration : 0;
    tracks.push({ title, artists: splitArtists(t.subtitle), duration: Math.round(dur / 1000) });
  }
  let cover;
  walk(entity.coverArt ?? entity.visualIdentity ?? entity, (o) => {
    if (!cover && typeof o.url === 'string' && /^https:\/\/.*(scdn|spotifycdn|mosaic)/.test(o.url)) cover = o.url;
  });
  const seen = (entity.trackList || []).length;
  return { kind, id, name: String(entity.name ?? entity.title), cover, tracks, total: tracks.length, seen, token };
}

async function fetchEmbed(kind, id) {
  try {
    const res = await fetch(`https://open.spotify.com/embed/${kind}/${id}`, { headers: { 'User-Agent': UA, 'Accept-Language': 'en' } });
    if (!res.ok) return null;
    const html = await res.text();
    const raw = html.match(/<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)?.[1];
    if (!raw) return null;
    return fromEmbed(JSON.parse(raw), kind, id);
  } catch { return null; }
}

async function fetchRest(kind, id, token, from) {
  const out = [];
  let url = `https://api.spotify.com/v1/${kind}s/${id}/tracks?offset=${from}&limit=50`;
  let total = null;
  for (let page = 0; url && page < 100; page++) {
    try {
      const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) break;
      const data = await res.json();
      total = data.total ?? total;
      for (const it of data.items ?? []) {
        const t = it.track ?? it;
        if (!t?.name || (t.type && t.type !== 'track')) continue;
        out.push({ title: t.name, artists: (t.artists ?? []).map((a) => a.name ?? '').filter(Boolean), duration: Math.round((t.duration_ms ?? 0) / 1000) });
      }
      url = data.next ?? null;
    } catch { break; }
  }
  return { tracks: out, total };
}

// --- matching ---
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
function score(want, got) {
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

async function matchTrack(want, searchFn) {
  const q = `${want.title.replace(/\s*[([].*?[)\]]/g, '')} ${want.artists[0] ?? ''}`.trim();
  let songs = [];
  try { songs = await searchFn(q); } catch { try { songs = await searchFn(q); } catch { return null; } }
  let best = null, bestScore = -1;
  for (const s of songs.slice(0, 8)) {
    const sc = score(want, s);
    if (sc > bestScore) { best = s; bestScore = sc; }
  }
  return best && bestScore >= MATCH_MIN ? best : null;
}

async function importSpotifyPlaylist(text, searchFn, onProgress) {
  const ref = await resolveLink(String(text).trim());
  if (!ref) return null;
  const list = await fetchEmbed(ref.kind, ref.id);
  if (!list) return null;
  const seen = list.seen ?? list.tracks.length;
  if (list.token && seen >= (ref.kind === 'album' ? 45 : 90)) {
    const more = await fetchRest(ref.kind, ref.id, list.token, seen);
    list.tracks.push(...more.tracks);
    if (more.total != null) list.total = Math.max(more.total, list.tracks.length);
  }
  list.total = Math.max(list.total, list.tracks.length);

  const songs = new Array(list.tracks.length).fill(null);
  let next = 0, done = 0, found = 0;
  const worker = async () => {
    while (next < list.tracks.length) {
      const i = next++;
      songs[i] = await matchTrack(list.tracks[i], searchFn);
      done++;
      if (songs[i]) found++;
      onProgress?.(done, found, list.tracks.length);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  onProgress?.(done, found, list.tracks.length);
  return { kind: ref.kind, id: ref.id, name: list.name, cover: list.cover, total: list.total, matched: found, songs: songs.filter(Boolean) };
}

module.exports = { importSpotifyPlaylist };
