// offline.js — katalog lokal & fallback untuk Mode Offline (parity Spotify).
// Menyediakan cari/beranda/radio dari konten lokal (unduhan, berkas lokal,
// riwayat, disukai, playlist, album/artis tersimpan) saat tanpa internet.

export function isOnline() { return navigator.onLine !== false; }

// Bangun indeks lagu lokal (dedup berdasarkan id).
export function buildLocalSongs(store) {
  const map = new Map();
  const add = (s) => { if (s && s.id && !map.has(s.id)) map.set(s.id, s); };

  // riwayat + disukai
  for (const h of store.history || []) add(h);
  for (const id of store.liked || []) {
    const h = (store.history || []).find((x) => x && x.id === id);
    if (h) add(h);
  }
  // playlist
  try {
    const pls = JSON.parse(localStorage.getItem('playlists') || '[]');
    for (const p of pls) for (const s of p.songs || []) add(s);
  } catch {}
  // album/artis tersimpan (dipakai sbg sumber query, bukan lagu utuh)
  return [...map.values()];
}

// Cari di katalog lokal.
export function searchLocal(q, songs) {
  const query = String(q || '').trim().toLowerCase();
  if (!query) return [];
  return songs.filter((s) =>
    (s.title || '').toLowerCase().includes(query) ||
    (s.artist || '').toLowerCase().includes(query) ||
    (s.album || '').toLowerCase().includes(query)
  ).slice(0, 30);
}

// Beranda offline: shelf dari konten lokal.
export function localHomeShelves(store, songs = buildLocalSongs(store)) {
  const shelves = [];

  // Lanjutkan dengarkan — dari riwayat (urutan terbaru, dedup).
  const seen = new Set();
  const recents = [];
  for (const h of store.history || []) {
    if (!h || !h.id || seen.has(h.id)) continue;
    seen.add(h.id); recents.push(h);
    if (recents.length >= 8) break;
  }
  if (recents.length) shelves.push({ title: 'Lanjutkan dengarkan', songs: recents });

  // Daily Mix — kelompok per artis dari katalog.
  const byArtist = new Map();
  for (const s of songs) {
    if (!s.artist) continue;
    const k = String(s.artist).trim();
    if (!byArtist.has(k)) byArtist.set(k, []);
    if (byArtist.get(k).length < 8) byArtist.get(k).push(s);
  }
  const mixes = [...byArtist.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 3);
  for (const [artist, list] of mixes) {
    if (list.length >= 2) shelves.push({ title: `Daily Mix: ${artist}`, songs: list });
  }

  return shelves;
}

// Kualitas/cakupan katalog (untuk info mode offline).
export function catalogInfo(store, songs = buildLocalSongs(store)) {
  const artists = new Set(songs.map((s) => s.artist).filter(Boolean));
  const albums = new Set(songs.map((s) => s.album).filter(Boolean));
  return { tracks: songs.length, artists: artists.size, albums: albums.size };
}
