// js/stats/tally.js — pure aggregation for listening history.
// Prefers the native Rust implementation (wasm) from `../wasm/stats_rs.js`;
// falls back to this JS implementation when the wasm cannot be loaded.

let impl = null;
try {
  const m = await import("../wasm/stats_rs.js");
  await m.default({ module_or_path: new URL("../wasm/stats_rs_bg.wasm", import.meta.url) });
  const wrap = fn => (...args) => JSON.parse(fn(...args.map(a => JSON.stringify(a))));
  impl = {
    tally: wrap(m.tally),
    topTrackIds: wrap(m.topTrackIds),
    recentTracks: wrap(m.recentTracks),
    wrappedData: wrap(m.wrappedData),
  };
} catch { /* native unavailable — use JS fallback */ }

export function tallyJS(list) {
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

export function topTrackIdsJS(log, n) {
  return log
    .filter(e => e.seconds > 0)
    .sort((a, b) => b.seconds - a.seconds)
    .slice(0, n).map(e => e.id);
}

export function recentTracksJS(log, n) {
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

export function wrappedDataJS(log, year) {
  const cut = new Date(year, 0, 1).getTime();
  const logY = log.filter(e => e.start >= cut);
  const t = tallyJS(logY);
  const secPerPlay = t.plays ? Math.round(t.seconds / t.plays) : 0;
  return { ...t, secPerPlay, year, total: logY.length };
}

export function tally(list) { return impl ? impl.tally(list) : tallyJS(list); }
export function topTrackIds(log, n) { return impl ? impl.topTrackIds(log, n) : topTrackIdsJS(log, n); }
export function recentTracks(log, n) { return impl ? impl.recentTracks(log, n) : recentTracksJS(log, n); }
export function wrappedData(log, year) { return impl ? impl.wrappedData(log, year) : wrappedDataJS(log, year); }
