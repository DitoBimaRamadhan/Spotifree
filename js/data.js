// ============================================================
// Spotifree - data & katalog
// Sumber audio: Jamendo API (musik bebas royalti, CC).
// Cover & gradien fallback dibuat lokal.
// ============================================================

// Client ID demo Jamendo (dipakai Jamendo untuk contoh publik).
const JAMENDO_CLIENT_ID = "581c706d";

// Katalog offline fallback — diputar via generator sintetis WebAudio
// (audio.js) saat API Jamendo tidak tersedia / key tidak valid.
const LOCAL_CATALOG = [
  { id: "l1", title: "Golden Hour", artist: "Aurora Waves", dur: 28, seed: 11 },
  { id: "l2", title: "Midnight Drive", artist: "Neon Harbor", dur: 30, seed: 23 },
  { id: "l3", title: "Paper Planes", artist: "Soft Static", dur: 26, seed: 37 },
  { id: "l4", title: "Low Tide", artist: "Marina & The Buoys", dur: 32, seed: 41 },
  { id: "l5", title: "Crystal Lake", artist: "Pine & Petal", dur: 29, seed: 47 },
  { id: "l6", title: "Signal", artist: "Mono District", dur: 24, seed: 53 },
  { id: "l7", title: "Slow Bloom", artist: "Aurora Waves", dur: 31, seed: 61 },
  { id: "l8", title: "Night Bus", artist: "Soft Static", dur: 27, seed: 67 },
  { id: "l9", title: "Alpine", artist: "Pine & Petal", dur: 33, seed: 71 },
  { id: "l10", title: "Electric Rain", artist: "Neon Harbor", dur: 25, seed: 79 },
];

function localTracks(query) {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return LOCAL_CATALOG.slice();
  return LOCAL_CATALOG.filter(t =>
    t.title.toLowerCase().includes(q) || t.artist.toLowerCase().includes(q));
}
export { localTracks };

// Isi default untuk playlist sistem (pl1-3) — ambil dari katalog offline.
// Dipakai saat belum ada track eksplisit di state.
export function defaultPlaylistTracks() {
  const t = (id) => LOCAL_CATALOG.find(x => x.id === id);
  const pick = (ids) => ids.map(t).filter(Boolean);
  return {
    pl1: pick(["l1", "l5", "l7", "l9"]),   // Fokus & Tenang
    pl2: pick(["l2", "l8", "l10", "l6"]),  // Energi Pagi
    pl3: pick(["l4", "l3", "l2", "l8"]),   // Perjalanan Malam
  };
}

export async function fetchJamendoTracks(query = "popular") {
  const url = `https://api.jamendo.com/v3.0/tracks/?client_id=${JAMENDO_CLIENT_ID}` +
    `&format=json&limit=24&order=popularity_total&search=${encodeURIComponent(query)}`;
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    // API balik status "failed" (mis. key invalid) → fallback offline
    if (data.headers && data.headers.status && data.headers.status !== "ok") throw new Error(data.headers.error_message);
    if (!data.results || !data.results.length) return [];
    return data.results.map(t => ({
      id: `j_${t.id}`,
      jamendoId: t.id,
      title: t.name,
      artist: t.artist_name,
      src: t.audio,
      dur: Number(t.duration) || 0,
      cover: t.album_image || t.image,
      seed: Number(t.id) || 1,
    }));
  } catch (e) {
    console.error("Jamendo fetch error:", e);
    return localTracks(query);
  }
}

// iTunes Search API — katalog musik nyata (mainstream), preview 30 dtk legal.
// CORS-friendly (Access-Control-Allow-Origin: *), jadi bisa dipanggil dari browser.
export async function fetchITunesTracks(query = "pop") {
  const url = `https://itunes.apple.com/search?media=music&term=${encodeURIComponent(query)}&limit=24`;
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const list = (data.results || []).filter(t => t.kind === "song" && t.previewUrl);
    return list.map(t => ({
      id: `it_${t.trackId}`,
      itunesId: t.trackId,
      title: t.trackName,
      artist: t.artistName,
      album: t.collectionName || "",
      src: t.previewUrl,
      dur: Math.min(Math.round(t.trackTimeMillis / 1000), 30) || 30, // stream = preview ~30 dtk
      cover: t.artworkUrl100 ? t.artworkUrl100.replace("100x100", "300x300") : "",
      seed: Number(t.trackId) || 1,
      provider: "iTunes",
      releaseDate: t.releaseDate || "",
    }));
  } catch (e) {
    console.error("iTunes fetch error:", e);
    return [];
  }
}

// Gabung beberapa sumber: iTunes (nyata) → Jamendo → katalog lokal.
export async function fetchMusicTracks(query = "popular") {
  const [it, jam] = await Promise.all([
    fetchITunesTracks(query),
    fetchJamendoTracks(query),
  ]);
  if (!it.length && !jam.length) return localTracks(query);
  return [...it, ...jam];
}

export const CATALOG = {
  categories: [
    { id: "chill", title: "Chill", desc: "Santai sejenak" },
    { id: "pop", title: "Pop", desc: "Lagu yang mudah diingat" },
    { id: "rock", title: "Rock", desc: "Energi maksimal" },
    { id: "electronic", title: "Electronic", desc: "Beat futuristik" },
    { id: "hip-hop", title: "Hip-Hop", desc: "Rhyme dan rhythm" },
    { id: "jazz", title: "Jazz", desc: "Alunan klasik" },
    { id: "indie", title: "Indie", desc: "Suara independen" },
    { id: "classical", title: "Klasik", desc: "Orkestra abadi" },
    { id: "metal", title: "Metal", desc: "Berat dan keras" },
    { id: "latin", title: "Latin", desc: "Irama hangat" },
  ],
  playlists: [
    { id: "pl1", title: "Fokus & Tenang", desc: "Untuk berkonsentrasi dan rileks", coverSeed: 1 },
    { id: "pl2", title: "Energi Pagi", desc: "Mengawali hari dengan semangat", coverSeed: 2 },
    { id: "pl3", title: "Perjalanan Malam", desc: "Soundtrack untuk berkendara", coverSeed: 3 },
  ],
};

export function coverStyle(seed) {
  // gradien deterministik dari seed, dipakai saat gambar tidak tersedia
  let a = Number(seed) || 0;
  const r = () => { a += 0x6D2B79F5; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); return (t >>> 0) / 4294967296; };
  const h1 = Math.floor(r() * 360);
  const h2 = (h1 + 40) % 360;
  return `background: linear-gradient(135deg, hsl(${h1},45%,38%), hsl(${h2},42%,26%));`;
}

export function initials(name) {
  return (name || "SF").split(/\s+/).map(w => w[0]).join("").slice(0, 2).toUpperCase();
}

export function fmtTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const s = Math.floor(sec % 60);
  return `${Math.floor(sec / 60)}:${s.toString().padStart(2, "0")}`;
}

export function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
