// ============================================================
// Spotifree - riwayat & statistik dengarkan
// Catat tiap lagu yang diputar ke localStorage (sf_history), lalu
// agregasi jadi ringkasan: top artis/lagu, menit diputar, Wrapped.
// Logic hitung murni di stats/tally.js (portable → Rust).
// ============================================================

import { tally, topTrackIds, recentTracks as recent, wrappedData as wrapped } from "./stats/tally.js";

const KEY = "sf_history";
const MAX_LOG = 3000;

let log = [];
try { const v = localStorage.getItem(KEY); log = v ? JSON.parse(v) : []; } catch {}
if (!Array.isArray(log)) log = [];
let active = null; // entri lagu yang sedang diputar

function save() { try { localStorage.setItem(KEY, JSON.stringify(log)); } catch {} }

function entriesSince(ms) {
  const cut = Date.now() - ms;
  return log.filter(e => e.start >= cut);
}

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

// ms = jendela waktu (mis. 30 hari); 0/undefined = semua waktu.
export function getStats(ms) { return tally(ms ? entriesSince(log, ms) : log); }

export function getTopTrackIds(ms, n) {
  return topTrackIds(ms ? entriesSince(log, ms) : log, n);
}

// n lagu terakhir yang benar-benar diputar (distinct).
export function recentTracks(n) { return recent(log, n); }

export function wrappedData(year) { return wrapped(log, year); }

export function historyCount() { return log.length; }

// n entri riwayat terakhir, terbaru dulu (untuk view #/history).
export function historyEntries(n = 100) {
  return log.slice(-n).reverse();
}
