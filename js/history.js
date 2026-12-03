// ============================================================
// Spotifree - riwayat & statistik dengarkan
// Catat tiap lagu yang diputar ke localStorage (sf_history), lalu
// agregasi jadi ringkasan: top artis/lagu, menit diputar, Wrapped.
// ============================================================

const KEY = "sf_history";
const MAX_LOG = 3000;

let log = [];
try { const v = localStorage.getItem(KEY); log = v ? JSON.parse(v) : []; } catch {}
if (!Array.isArray(log)) log = [];
let active = null; // entri lagu yang sedang diputar

function save() { try { localStorage.setItem(KEY, JSON.stringify(log)); } catch {} }

// Dipanggil saat lagu mulai diputar → finalkan entri lama, buka entri baru.
export function trackPlay(t) {
  flushActive(0);
  active = {
    id: t.id,
    title: t.title,
    artist: t.artist || "",
    dur: Number(t.dur) || 0,
    provider: t.provider || "",
    start: Date.now(),
  };
  log.push(active);
  if (log.length > MAX_LOG) log.splice(0, log.length - MAX_LOG);
  save();
}

// Finalkan entri aktif dengan detik yang benar-benar terputar.
export function flushActive(sec) {
  if (!active) return;
  const s = Math.max(0, Math.min(sec || 0, active.dur > 0 ? active.dur : 60));
  active.seconds = s;
  save();
  active = null;
}

function entriesSince(ms) {
  const cut = Date.now() - ms;
  return log.filter(e => e.start >= cut);
}

function tally(list) {
  const artists = {}, tracks = {};
  let seconds = 0;
  for (const e of list) {
    seconds += e.seconds || 0;
    if (e.artist) artists[e.artist] = (artists[e.artist] || 0) + 1;
    if (e.title) {
      const k = e.title + "\u0000" + e.artist;
      tracks[k] = (tracks[k] || 0) + 1;
    }
  }
  const topArtists = Object.entries(artists)
    .map(([name, plays]) => ({ name, plays }))
    .sort((a, b) => b.plays - a.plays).slice(0, 8);
  const topTracks = Object.entries(tracks)
    .map(([k, plays]) => {
      const i = k.indexOf("\u0000");
      return { title: k.slice(0, i), artist: k.slice(i + 1), plays };
    })
    .sort((a, b) => b.plays - a.plays).slice(0, 10);
  return { seconds, plays: list.length, topArtists, topTracks };
}

// ms = jendela waktu (mis. 30 hari); 0/undefined = semua waktu.
export function getStats(ms) { return tally(ms ? entriesSince(ms) : log); }

export function getTopTrackIds(ms, n) {
  return (ms ? entriesSince(ms) : log)
    .filter(e => e.seconds > 0)
    .sort((a, b) => b.seconds - a.seconds)
    .slice(0, n).map(e => e.id);
}

// n lagu terakhir yang benar-benar diputar (distinct).
export function recentTracks(n) {
  const seen = new Set();
  const out = [];
  for (const e of [...log].reverse()) {
    if (seen.has(e.id)) continue;
    seen.add(e.id);
    out.push(e);
    if (out.length >= n) break;
  }
  return out;
}

export function wrappedData(year) {
  const cut = new Date(year, 0, 1).getTime();
  const logY = log.filter(e => e.start >= cut);
  const t = tally(logY);
  const secPerPlay = t.plays ? Math.round(t.seconds / t.plays) : 0;
  return { ...t, secPerPlay, year, total: logY.length };
}

export function historyCount() { return log.length; }
