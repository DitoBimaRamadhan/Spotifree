// ============================================================
// Spotifree - discovery: radio, smart shuffle, Rilisan Baru
// ============================================================
import { fetchMusicTracks, fetchITunesTracks, localTracks, shuffle } from "./data.js";

// Shuffle yang "pintar": beratkan lagu yang disukai di depan antrean.
export function smartShuffle(list, likes) {
  const arr = list.slice();
  const liked = arr.filter(t => likes.has(t.id));
  const rest = arr.filter(t => !likes.has(t.id));
  return [...shuffle(liked), ...shuffle(rest)];
}

// Radio dari satu lagu seed: artis sama dulu, lalu album, lalu katalog.
export async function playRadio(seed) {
  let tracks = [];
  const artist = String(seed.artist || "").trim();
  if (artist) tracks = await fetchMusicTracks(artist);
  if (tracks.length < 3 && seed.album) tracks = await fetchMusicTracks(seed.album);
  if (tracks.length < 3) tracks = shuffle(await fetchMusicTracks("popular"));
  if (!tracks.length) tracks = shuffle(localTracks(""));
  tracks = tracks.filter(t => t.id !== seed.id).slice(0, 39);
  return [seed, ...tracks];
}

// Feed Rilisan Baru: gabung beberapa kategori iTunes, urutkan oleh tanggal rilis.
export async function newReleases() {
  const queries = ["pop", "rock", "electronic", "hip-hop", "jazz"];
  const sets = await Promise.all(queries.map(q => fetchITunesTracks(q)));
  const seen = new Set();
  const out = [];
  for (const list of sets) for (const t of list) {
    if (seen.has(t.id)) continue;
    seen.add(t.id);
    out.push(t);
  }
  out.sort((a, b) => (a.releaseDate || "") < (b.releaseDate || "") ? 1 : (a.releaseDate || "") > (b.releaseDate || "") ? -1 : 0);
  return out.slice(0, 24);
}
