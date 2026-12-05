// ============================================================
// Spotifree - aplikasi utama
// Router hash, render view, kontrol pemutar, persisten lokal.
// Fitur: riwayat + statistik, radio, Wrapped, antrean, sleep timer,
// crossfade, lirik, beranda adaptif waktu.
// ============================================================
import { CATALOG, fetchMusicTracks, defaultPlaylistTracks, localTracks, coverStyle, initials, fmtTime, shuffle } from "./data.js";
import { Player } from "./audio.js";
import { trackPlay, flushActive, getStats, wrappedData, getTopTrackIds, historyCount, recentTracks, historyEntries } from "./history.js";
import { playRadio, newReleases } from "./radio.js";

const $ = (id) => document.getElementById(id);

// cache lagu yang pernah di-fetch, agar klik/href bisa resolve
const trackCache = new Map();
function cacheTracks(list) { list.forEach(t => trackCache.set(t.id, t)); return list; }

// ---------- state & persisten ----------
function loadJSON(key, def) {
  try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : def; } catch { return def; }
}
function normalizeLikes(raw) {
  const m = new Map();
  const arr = Array.isArray(raw) ? raw : [];
  for (const x of arr) {
    if (typeof x === "string") m.set(x, { id: x });
    else if (x && x.id) m.set(String(x.id), {
      id: String(x.id), title: x.title || "", artist: x.artist || "",
      dur: Number(x.dur) || 0, seed: Number(x.seed) || 1,
      cover: x.cover || "", src: x.src || "",
    });
  }
  return m;
}
const state = {
  likes: normalizeLikes(loadJSON("sf_likes", [])),
  userPlaylists: loadJSON("sf_playlists", []),
  localTracks: [],
  playlistTracks: defaultPlaylistTracks(),
};
const MAX_LOCAL_TRACKS = 50;
const localUrls = new Set();
const saveLikes = () => localStorage.setItem("sf_likes", JSON.stringify([...state.likes.values()]));
const savePlaylists = () => localStorage.setItem("sf_playlists", JSON.stringify(state.userPlaylists));

function resolveLiked() {
  return [...state.likes.values()]
    .map(meta => trackCache.get(meta.id) || meta)
    .filter(Boolean);
}

// ---------- player ----------
const player = new Player();
player.likeFn = (id) => state.likes.has(id);
player.onNotify = (msg) => toast(msg);
player.onChange = renderPlayer;
// kreditkan detik yang benar-benar terputar sebelum lagu berganti
player.onTrackEnd = (t, sec) => flushActive(t ? Math.max(0, sec) : 0);
// autoplay: saat antrean habis & repeat=off, lanjutkan radio dari lagu terakhir
player.onQueueEnd = async (lastTrack) => {
  if (!lastTrack) return;
  try {
    const list = await playRadio(lastTrack);
    if (!list || !list.length) return;
    player.setQueue(list.map(t => ({ ...t })), 0, true);
    toast("Autoplay: radio dilanjutkan");
  } catch {}
};

let lastLogId = null;
function syncHistory() {
  const t = player.current();
  if (!t) { flushActive(0); lastLogId = null; return; }
  if (t.id !== lastLogId) {
    flushActive(player.getElapsed());
    trackPlay(t);
    lastLogId = t.id;
  }
}

// ---------- toast ----------
let toastTimer;
function toast(msg) {
  const el = $("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
}

// ---------- escape & helper ----------
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

document.addEventListener("error", (e) => {
  const el = e.target;
  if (el && el.tagName === "IMG") el.style.display = "none";
}, true);

function coverHTML(seed, extra = "") {
  return `<div class="cover ${extra}" style="${coverStyle(seed)}">${initials("SF")}</div>`;
}

const isCurrent = (id) => player.current() && player.current().id === id;

// ---------- routing ----------
const routes = {
  "": homeView,
  home: homeView,
  search: searchView,
  library: libraryView,
  playlist: playlistView,
  track: trackView,
  browse: browseView,
  stats: statsView,
  wrapped: wrappedView,
  history: historyView,
};

function parseRoute() {
  const h = location.hash.replace(/^#\//, "").replace(/^#/, "");
  const [base, param] = h.split("/");
  let p = param || "";
  try { p = decodeURIComponent(p); } catch {}
  return { base: base || "home", param: p };
}

let renderToken = 0;
async function render() {
  const { base, param } = parseRoute();
  const view = $("view");
  const fn = routes[base] || homeView;
  const token = ++renderToken;
  closePlMenu();
  view.innerHTML = `<div class="spin" role="status" aria-label="Memuat"></div>`;
  syncNav(base);
  try {
    const html = await fn(param);
    if (token !== renderToken) return;
    view.innerHTML = html || emptyState("Tidak ada konten");
  } catch (e) {
    if (token !== renderToken) return;
    console.error(e);
    view.innerHTML = emptyState("Gagal memuat data. Periksa koneksi lalu coba lagi.");
  }
  view.scrollTop = 0;
}

function syncNav(base) {
  document.querySelectorAll(".nav-item[data-route]").forEach(a => {
    a.classList.toggle("active", a.dataset.route === base);
  });
}

// ---------- render tracklist ----------
function tracklistHTML(tracks, ctxAction, opts = {}) {
  return `<div class="tracklist" role="listbox" aria-label="Daftar lagu">` +
    tracks.map((t, i) => {
      const rm = opts.showRemove
        ? `<button type="button" class="icon-btn mini" data-action="rm-from-pl" data-id="${esc(t.id)}" aria-label="Hapus dari playlist">
             <svg aria-hidden="true" viewBox="0 0 24 24" class="ic"><path d="M6 6h12v2H6zM9 4h6v2H9zM8 9h2v8H8zM14 9h2v8h-2z"/></svg>
           </button>`
        : "";
      return `<div class="track ${isCurrent(t.id) ? "play" : ""}" role="option" tabindex="0" data-action="${ctxAction}" data-index="${i}">
        <span class="track-num">${i + 1}</span>
        <div class="track-info">
          <div class="track-title">${esc(t.title)}</div>
          <div class="track-artist">${esc(t.artist || "")}</div>
        </div>
        <button type="button" class="icon-btn like-inline ${state.likes.has(t.id) ? "liked" : ""}" data-action="like" data-id="${esc(t.id)}" aria-label="${state.likes.has(t.id) ? "Batal sukai" : "Sukai"}">
          <svg aria-hidden="true" viewBox="0 0 24 24" class="ic"><path d="M12 21s-7.5-4.8-10-8.5C.5 9.6 1.9 6 5 6c2 0 3.4 1.2 4 2.4C9.6 7.2 11 6 13 6c3.1 0 4.5 3.6 3 6.5C18.5 16.2 12 21 12 21z"/></svg>
        </button>
        <button type="button" class="icon-btn mini" data-action="add-pl" data-id="${esc(t.id)}" aria-label="Tambah ke playlist">
          <svg aria-hidden="true" viewBox="0 0 24 24" class="ic"><path d="M12 5v14M5 12h14"/></svg>
        </button>
        <button type="button" class="icon-btn mini" data-action="radio" data-index="${i}" aria-label="Putar radio lagu ini">
          <svg aria-hidden="true" viewBox="0 0 24 24" class="ic"><path d="M3 3l12 9-12 9V3zm13 0h3v18h-3V3z"/></svg>
        </button>
        ${rm}
        <span class="track-dur">${fmtTime(t.dur || 0)}</span>
      </div>`;
    }).join("") + `</div>`;
}

function coverImg(t, extra = "") {
  const grad = coverStyle(t.seed);
  const img = t.cover
    ? `<img src="${esc(t.cover)}" alt="" width="160" height="160" loading="lazy" style="width:100%;height:100%;object-fit:cover;border-radius:inherit">`
    : initials("SF");
  return `<div class="cover ${extra}" style="${grad}">${img}</div>`;
}

// ---------- beranda adaptif waktu + "dibuat untukmu" ----------
function greeting() {
  const h = new Date().getHours();
  if (h < 11) return { label: "Selamat pagi", sub: "Suguhan untuk memulai hari." };
  if (h < 18) return { label: "Selamat siang", sub: "Isi jeda siangmu." };
  return { label: "Selamat malam", sub: "Santai menuju akhir hari." };
}

function madeForYouTracks() {
  const ids = getTopTrackIds(30 * 86400000, 12);
  const out = [];
  for (const id of ids) {
    const t = trackCache.get(id) || state.likes.get(id);
    if (t && !out.some(x => x.id === id)) out.push(t);
  }
  for (const t of resolveLiked()) {
    if (!out.some(x => x.id === t.id)) out.push(t);
    if (out.length >= 6) break;
  }
  if (out.length < 6) out.push(...cacheTracks(localTracks("")).slice(0, 6 - out.length));
  return out.slice(0, 6);
}

async function homeView() {
  const [chill, newRel] = await Promise.all([fetchMusicTracks("chill"), fetchMusicTracks("new releases")]);
  let homeTracks = cacheTracks(chill);
  if (!homeTracks.length) homeTracks = cacheTracks(localTracks(""));
  const madePlaylists = CATALOG.playlists;
  let releases = cacheTracks(newRel);
  if (!releases.length) releases = cacheTracks(shuffle(localTracks("")));
  // coba feed Rilisan Baru yang lebih kaya; jika gagal pakai hasil awal
  try {
    const nr = cacheTracks(await newReleases());
    if (nr.length) releases = nr;
  } catch {}

  const g = greeting();
  const made = madeForYouTracks();
  const showMade = historyCount() > 0 || made.length > 0;
  const played = recentTracks(6).map(e => trackCache.get(e.id)).filter(Boolean);

  return `
    <div class="page-head">
      <h1>${g.label}</h1>
      <div class="home-chips">
        <a class="chip" href="#/browse/chill">Chill</a>
        <a class="chip" href="#/browse/pop">Pop</a>
        <a class="chip" href="#/browse/rock">Rock</a>
        <a class="chip" href="#/stats">Statistik</a>
        <a class="chip" href="#/wrapped">Wrapped</a>
        <a class="chip" href="#/history">Riwayat</a>
      </div>
      <a class="dl-banner" href="https://github.com/DitoBimaRamadhan/Spotifree/releases/latest" target="_blank" rel="noopener">
        <span class="dl-banner-ic">
          <svg aria-hidden="true" viewBox="0 0 24 24" class="ic"><path d="M12 3v9m0 0l-4-4m4 4l4-4M6 15v3h12v-3"/></svg>
        </span>
        <span class="dl-banner-body">
          <strong>Spotifree untuk Windows</strong>
          <small>Unduh aplikasi desktop — YouTube Music, UI liquid glass</small>
        </span>
        <span class="dl-banner-btn">Unduh</span>
      </a>
    </div>
    ${played.length ? section("Baru Diputar", `<div class="grid wide">${played.map(t => {
      return `<a class="card" href="#/track/${esc(t.id)}">
        <div class="cover" style="${coverStyle(t.seed)}">${t.cover ? `<img src="${esc(t.cover)}" alt="${esc(t.title)}">` : initials("SF")}</div>
        <div class="card-title">${esc(t.title)}</div>
        <div class="card-sub">${esc(t.artist)}</div></a>`;
    }).join("")}</div>`) : ""}
    ${section("Baru Dilihat", `<div class="grid wide">${homeTracks.slice(0, 6).map(t => {
      return `<a class="card" href="#/track/${esc(t.id)}">
        <div class="cover" style="${coverStyle(t.seed)}">${t.cover ? `<img src="${esc(t.cover)}" alt="${esc(t.title)}">` : initials("SF")}</div>
        <div class="card-title">${esc(t.title)}</div>
        <div class="card-sub">${esc(t.artist)}</div></a>`;
    }).join("")}</div>`)}
    ${showMade ? section("Dibuat untukmu (Dengarkanmu)", `<div class="grid wide">${made.map(t => {
      return `<a class="card" href="#/track/${esc(t.id)}">
        <div class="cover" style="${coverStyle(t.seed)}">${t.cover ? `<img src="${esc(t.cover)}" alt="${esc(t.title)}">` : initials("SF")}</div>
        <div class="card-title">${esc(t.title)}</div>
        <div class="card-sub">${esc(t.artist)}</div></a>`;
    }).join("")}</div>`) : ""}
    ${section("Dibuat untukmu", `<div class="grid">${madePlaylists.map(p => `
      <a class="card" href="#/playlist/${p.id}">
        <div class="cover" style="${coverStyle(p.coverSeed)}">${initials(p.title)}</div>
        <div class="card-title">${esc(p.title)}</div>
        <div class="card-sub">${esc(p.desc)}</div></a>`).join("")}</div>`)}
    ${section("Jelajahi", `<div class="grid">${CATALOG.categories.map((c, i) => `
      <a class="card" href="#/browse/${c.id}">
        <div class="cover" style="${coverStyle(i + 90)}">${initials(c.title)}</div>
        <div class="card-title">${esc(c.title)}</div>
        <div class="card-sub">${esc(c.desc)}</div></a>`).join("")}</div>`)}
    ${section("Rilisan Terbaru", `
      <div class="section-side"><button type="button" class="icon-btn mini" data-action="refresh-releases" aria-label="Muat ulang rilis"><svg aria-hidden="true" viewBox="0 0 24 24" class="ic"><path d="M17.65 6.35A8 8 0 1 0 19.7 13h-2.1a6 6 0 1 1-1.4-5.4L13 11h7V4l-2.35 2.35z"/></svg></button></div>
      <div class="grid">${releases.slice(0, 6).map(al => {
      return `<a class="card" href="#/track/${esc(al.id)}"><div class="cover" style="${coverStyle(al.seed)}">${al.cover ? `<img src="${esc(al.cover)}" alt="${esc(al.title)}">` : initials("SF")}</div><div class="card-title">${esc(al.title)}</div><div class="card-sub">${esc(al.artist)}</div></a>`;
    }).join("")}</div>`)}
  `;
}

function section(title, inner) {
  return `<div class="section-head"><h2>${esc(title)}</h2></div>${inner}`;
}

function searchView() {
  return `
    <div class="page-head">
      <h1>Cari</h1>
      <div class="search-box">
        <input type="search" id="q" class="search-input" placeholder="Lagu, artis, atau album" autocomplete="off">
      </div>
    </div>
    <div id="searchResults">
      <div class="placeholder"><p>Ketik kata kunci di atas untuk mencari musik!</p></div>
    </div>
  `;
}

async function browseView(catId) {
  const cat = CATALOG.categories.find(c => c.id === catId);
  const title = cat ? cat.title : "Jelajahi";
  const query = cat ? cat.title.toLowerCase() : "popular";
  let tracks = cacheTracks(await fetchMusicTracks(query));
  if (!tracks.length) tracks = cacheTracks(localTracks(""));
  state.browseTracks = tracks;

  return `
    <div class="page-head"><h1>${esc(title)}</h1></div>
    ${section("Lagu Populer", tracklistHTML(tracks, "browse"))}
  `;
}

function libraryView() {
  const likedTracks = resolveLiked();
  const pls = [
    ...CATALOG.playlists.map(p => ({ ...p, system: true })),
    ...state.userPlaylists.filter(p => p && p.id),
  ];
  return `
    <div class="page-head">
      <div class="head-row">
        <h1>Koleksi</h1>
        <button type="button" class="btn-ghost" data-action="create-pl">＋ Buat playlist</button>
      </div>
    </div>
    <div class="grid">
      <a class="card" href="#/playlist/liked">
        <div class="cover" style="background:linear-gradient(135deg,#3a3f6e,#1f2237)">♥</div>
        <div class="card-title">Lagu yang Disukai</div>
        <div class="card-sub">${likedTracks.length} lagu</div></a>
      ${pls.map(p => `
        <a class="card" href="#/playlist/${esc(p.id)}">
          <div class="cover" style="${coverStyle(p.id.length * 7919 + (p.trackIds ? p.trackIds.length : 3))}">${initials(p.title)}</div>
          <div class="card-title">${esc(p.title)}</div>
          <div class="card-sub">${esc(p.desc || "")}</div></a>`).join("")}
      ${state.localTracks.length ? `
        <a class="card" href="#/playlist/local">
          <div class="cover" style="background:linear-gradient(135deg,#2e4a3b,#1f2237)">L</div>
          <div class="card-title">Musik Lokal</div>
          <div class="card-sub">${state.localTracks.length} file</div></a>` : ""}
    </div>
    ${state.localTracks.length === 0 ? `
      <div class="placeholder">
        <p>Belum ada file lokal. Gunakan "Tambah musik lokal" untuk memutar file milikmu.</p>
      </div>` : ""}
  `;
}

function playlistView(id) {
  if (id === "liked") {
    const tracks = resolveLiked();
    return detailPage({ kind: "Playlist", title: "Lagu yang Disukai", sub: `${tracks.length} lagu`, tracks, coverGrad: "linear-gradient(135deg,#3a3f6e,#1f2237)" });
  }
  if (id === "local") {
    const tracks = state.localTracks;
    return detailPage({ kind: "Playlist", title: "Musik Lokal", sub: `${tracks.length} file dari perangkatmu`, tracks });
  }
  if (id.startsWith("u_")) {
    const pl = state.userPlaylists.find(p => p.id === id);
    if (!pl) return emptyState("Playlist tidak ditemukan");
    const tracks = pl.trackIds.map(x => trackCache.get(x)).filter(Boolean);
    return detailPage({
      kind: "Playlist", title: pl.title, sub: pl.desc || `${tracks.length} lagu`, tracks,
      coverSeed: Number(id.slice(-4)) % 360 || 1,
      extraControls: `<button type="button" class="btn-ghost" data-action="del-pl">Hapus playlist</button>`,
      showRemove: true,
    });
  }
  const pl = CATALOG.playlists.find(p => p.id === id);
  if (!pl) return emptyState("Playlist tidak ditemukan");
  const tracks = state.playlistTracks[id] || [];
  return detailPage({ kind: "Playlist", title: pl.title, sub: pl.desc, tracks, coverSeed: Number(id.slice(-1)) });
}

function trackView(id) {
  const t = trackCache.get(id);
  if (!t) return emptyState("Lagu tidak ditemukan. Buka dari beranda atau hasil pencarian.");
  return detailPage({ kind: "Lagu", title: t.title, sub: t.artist || "", tracks: [t], coverSeed: t.seed });
}

function detailPage(opt) {
  const { kind, title, sub, tracks, coverSeed, coverGrad, extraControls, showRemove } = opt;
  const cover = coverGrad
    ? `<div class="cover" style="background:${coverGrad}">${initials(title)}</div>`
    : `${coverHTML(coverSeed, "")}`;
  const seedTrack = tracks[0];
  return `
    <div class="detail">
      ${cover}
      <div>
        <div class="detail-kind">${esc(kind)}</div>
        <div class="detail-title">${esc(title)}</div>
        <div class="detail-sub">${esc(sub)}</div>
        <div class="play-row">
          <button type="button" class="play-btn" data-action="play-context" data-ctx="context" aria-label="Putar semua">
            <svg aria-hidden="true" viewBox="0 0 24 24" class="ic play-ic"><path d="M8 5v14l11-7z"/></svg>
          </button>
          ${seedTrack ? `<button type="button" class="btn-ghost" data-action="radio" data-index="0" aria-label="Putar radio">Radio</button>` : ""}
          ${extraControls || ""}
        </div>
      </div>
    </div>
    ${tracklistHTML(tracks, "context", { showRemove })}
    ${!tracks.length ? emptyState("Belum ada lagu di sini") : ""}
  `;
}

function emptyState(msg) {
  return `<div class="placeholder"><p>${esc(msg)}</p></div>`;
}

// ---------- statistik ----------
function statRow(list, playable) {
  if (!list.length) return emptyState("Belum ada data. Putar beberapa lagu dulu.");
  return `<ol class="stat-list">` + list.map((x, i) => {
    const t = playable ? (trackCache.get(x.id) || null) : null;
    const left = t
      ? `<button type="button" class="stat-play" data-action="play-track" data-id="${esc(x.id)}" aria-label="Putar"><svg aria-hidden="true" viewBox="0 0 24 24" class="ic"><path d="M8 5v14l11-7z"/></svg></button>`
      : `<span class="stat-rank">${i + 1}</span>`;
    const sub = x.artist || `${x.plays}× diputar`;
    return `<li class="stat-row">${left}<div class="stat-info"><div class="stat-title">${esc(x.title || x.name)}</div><div class="stat-sub">${esc(sub)}</div></div><span class="stat-val">${x.plays}×</span></li>`;
  }).join("") + `</ol>`;
}

async function statsView() {
  const d30 = getStats(30 * 86400000);
  const all = getStats();
  const fmtMin = (s) => `${Math.max(1, Math.round(s / 60))} mnt`;
  const rows = (s) => s.topTracks.map(t => ({ id: "", title: t.title, artist: t.artist, plays: t.plays }));
  return `
    <div class="page-head"><h1>Statistik</h1><p class="detail-sub">Berdasarkan riwayat putar di perangkat ini.</p></div>
    <div class="stat-cards">
      <div class="stat-card"><div class="sc-num">${fmtMin(d30.seconds)}</div><div class="sc-lbl">Menit · 30 hari</div></div>
      <div class="stat-card"><div class="sc-num">${fmtMin(all.seconds)}</div><div class="sc-lbl">Menit · semua waktu</div></div>
      <div class="stat-card"><div class="sc-num">${all.plays}</div><div class="sc-lbl">Total putar</div></div>
      <div class="stat-card"><div class="sc-num">${d30.topArtists.length ? d30.topArtists[0].name : "—"}</div><div class="sc-lbl">Artis teratas</div></div>
    </div>
    ${section("Top Artis", statRow(d30.topArtists, false))}
    ${section("Top Lagu · 30 hari", statRow(rows(d30), true))}
  `;
}

// ---------- Wrapped ----------
async function wrappedView() {
  const w = wrappedData(new Date().getFullYear());
  const fmtMin = (s) => `${Math.max(1, Math.round(s / 60))}`;
  return `
    <div class="page-head"><h1>Spotifree Wrapped</h1><p class="detail-sub">Ringkasan tahun ${w.year}.</p></div>
    <div class="wrapped-hero">
      <div class="wp-ic">🎧</div>
      <div class="wp-num">${fmtMin(w.seconds)}</div>
      <div class="wp-lbl">menit diputar di ${w.year}</div>
      <button type="button" class="btn-ghost" data-action="share-wrapped">Salin ringkasan</button>
    </div>
    ${section("Top Artis", statRow(w.topArtists, false))}
    ${section("Top Lagu", statRow(w.topTracks.map(t => ({ id: "", title: t.title, artist: t.artist, plays: t.plays })), true))}
    <div class="stat-cards">
      <div class="stat-card"><div class="sc-num">${w.total}</div><div class="sc-lbl">Lagu diputar</div></div>
      <div class="stat-card"><div class="sc-num">${w.secPerPlay}s</div><div class="sc-lbl">Rata-rata per putar</div></div>
    </div>
  `;
}

// ---------- Riwayat putar ----------
function historyView() {
  const entries = historyEntries(100).filter(e => e.title);
  if (!entries.length) return emptyState("Belum ada riwayat putar. Putar lagu dulu.");
  const rows = entries.map((e, i) => {
    const t = trackCache.get(e.id) || { title: e.title, artist: e.artist || "" };
    const when = new Date(e.start).toLocaleString("id-ID", { dateStyle: "short", timeStyle: "short" });
    const mins = Math.max(1, Math.round((e.seconds || 0) / 60));
    return `<div class="track">
      <span class="track-num">${i + 1}</span>
      <div class="track-info">
        <div class="track-title">${esc(t.title)}</div>
        <div class="track-artist">${esc(e.artist || "")}</div>
      </div>
      <button type="button" class="icon-btn mini" data-action="play-track" data-id="${esc(e.id)}" aria-label="Putar">
        <svg aria-hidden="true" viewBox="0 0 24 24" class="ic"><path d="M8 5v14l11-7z"/></svg>
      </button>
      <span class="track-dur">${mins} mnt · ${when}</span>
    </div>`;
  }).join("");
  return section("Riwayat Putar", `<div class="tracklist">${rows}</div>`);
}

// ---------- pencarian (API) ----------
let searchTimer;
let searchToken = 0;
function doSearch(q) {
  const box = $("searchResults");
  if (!box) return;
  const s = q.trim();
  clearTimeout(searchTimer);
  if (!s) {
    box.innerHTML = `<div class="placeholder"><p>Ketik kata kunci di atas untuk mencari musik!</p></div>`;
    state.searchResults = [];
    return;
  }
  box.innerHTML = `<div class="spin" role="status" aria-label="Mencari"></div>`;
  const myToken = ++searchToken;
  searchTimer = setTimeout(async () => {
    const tracks = cacheTracks(await fetchMusicTracks(s));
    if (myToken !== searchToken) return;
    state.searchResults = tracks;
    if (!$("searchResults")) return;
    $("searchResults").innerHTML = tracks.length
      ? section("Hasil Pencarian", tracklistHTML(tracks, "search"))
      : emptyState(`Tidak ada hasil untuk "${q}". Coba kata lain.`);
  }, 350);
}
document.addEventListener("input", (e) => { if (e.target.id === "q") doSearch(e.target.value); });

// ---------- radio ----------
async function startRadio(track) {
  const list = await playRadio(track);
  player.setQueue(list.map(t => ({ ...t })), 0, true);
  toast("Radio dimulai dari " + track.title);
}

// ---------- event delegation: view ----------
$("view").addEventListener("click", (e) => {
  const target = e.target.closest("[data-action]");
  if (!target) return;
  const a = target.dataset.action;
  if (a === "like") { toggleLike(target.dataset.id, target); return; }
  if (a === "radio") {
    const t = contextTracks()[Number(target.dataset.index || 0)];
    if (t) startRadio(t);
    return;
  }
  if (a === "play-track") { const t = trackCache.get(target.dataset.id); if (t) player.setQueue([{ ...t }], 0, true); return; }
  if (a === "refresh-releases") { render(); return; }
  if (a === "share-wrapped") {
    const w = wrappedData(new Date().getFullYear());
    const txt = `Spotifree Wrapped ${w.year}: ${w.plays} putar, ${Math.max(1, Math.round(w.seconds / 60))} menit. Artis teratas: ${w.topArtists[0] ? w.topArtists[0].name : "—"}.`;
    navigator.clipboard.writeText(txt).then(() => toast("Ringkasan disalin")).catch(() => toast(txt));
    return;
  }
  if (a === "create-pl") {
    const name = prompt("Nama playlist baru:");
    if (name && name.trim()) { const pl = createPlaylist(name.trim()); location.hash = "#/playlist/" + pl.id; }
    return;
  }
  if (a === "add-pl") { openPlMenu(target.dataset.id, target); suppressClose = true; return; }
  if (a === "rm-from-pl") { removeFromPlaylist(parseRoute().param, target.dataset.id); render(); return; }
  if (a === "del-pl") {
    if (confirm("Hapus playlist ini?")) { deletePlaylist(parseRoute().param); location.hash = "#/library"; }
    return;
  }
  playContextTrackList(Number(target.dataset.index || 0));
});

$("view").addEventListener("keydown", (e) => {
  const isEnter = e.key === "Enter";
  const isSpace = e.key === " " && document.activeElement === e.target;
  if (!isEnter && !isSpace) return;
  const t = e.target.closest("[data-action]");
  if (!t) return;
  e.preventDefault();
  const a = t.dataset.action;
  if (a === "like") { toggleLike(t.dataset.id, t); return; }
  if (a === "radio") { const tr = contextTracks()[Number(t.dataset.index || 0)]; if (tr) startRadio(tr); return; }
  if (a === "play-track") { const tr = trackCache.get(t.dataset.id); if (tr) player.setQueue([{ ...tr }], 0, true); return; }
  playContextTrackList(Number(t.dataset.index || 0));
});

function contextTracks() {
  const { base, param } = parseRoute();
  if (base === "search") return state.searchResults;
  if (base === "track") { const t = trackCache.get(param); return t ? [t] : []; }
  if (base === "playlist") {
    if (param === "liked") return resolveLiked();
    if (param === "local") return state.localTracks;
    if (param.startsWith("u_")) {
      const pl = state.userPlaylists.find(p => p.id === param);
      return pl ? pl.trackIds.map(x => trackCache.get(x)).filter(Boolean) : [];
    }
    return state.playlistTracks[param] || [];
  }
  if (base === "browse") return state.browseTracks || [...trackCache.values()];
  return [...trackCache.values()];
}

function playContextTrackList(index) {
  const tracks = contextTracks();
  if (!tracks.length) return;
  const i = Math.min(index, tracks.length - 1);
  player.setQueue(tracks.map(t => ({ ...t })), i, true);
}

function toggleLike(id, btn) {
  if (state.likes.has(id)) {
    state.likes.delete(id);
    toast("Dihapus dari lagu disukai");
  } else {
    const t = trackCache.get(id) || (player.current() && player.current().id === id ? player.current() : null);
    if (!t) { toast("Lagu tidak dapat disukai"); return; }
    state.likes.set(id, {
      id: t.id, title: t.title, artist: t.artist || "",
      dur: Number(t.dur) || (Number(t.seed) ? 120 : 0), seed: Number(t.seed) || 1,
      cover: t.cover || "", src: t.src || "",
    });
    toast("Ditambahkan ke lagu disukai");
  }
  saveLikes();
  if (btn) {
    btn.classList.toggle("liked", state.likes.has(id));
    btn.setAttribute("aria-label", state.likes.has(id) ? "Batal sukai" : "Sukai");
  }
  renderPlayer();
}

// ---------- manajemen playlist pengguna ----------
function createPlaylist(title) {
  const pl = { id: "u_" + Date.now(), title, desc: "", trackIds: [] };
  state.userPlaylists.push(pl);
  savePlaylists();
  return pl;
}
function addToPlaylist(plId, trackId) {
  const pl = state.userPlaylists.find(p => p.id === plId);
  if (!pl) { toast("Playlist tidak ditemukan"); return; }
  if (pl.trackIds.includes(trackId)) { toast("Lagu sudah ada di playlist ini"); return; }
  pl.trackIds.push(trackId);
  savePlaylists();
  toast("Ditambahkan ke " + pl.title);
}
function playNext(trackId) {
  const t = trackCache.get(trackId) || state.likes.get(trackId);
  if (!t) { toast("Lagu tidak dapat diputar"); return; }
  const pos = player.index < 0 ? 0 : player.index + 1;
  player.queue.splice(pos, 0, { ...t });
  player._emit();
  toast("Masuk antrean berikutnya");
}
function removeFromPlaylist(plId, trackId) {
  const pl = state.userPlaylists.find(p => p.id === plId);
  if (!pl) return;
  pl.trackIds = pl.trackIds.filter(x => x !== trackId);
  savePlaylists();
}
function deletePlaylist(plId) {
  const i = state.userPlaylists.findIndex(p => p.id === plId);
  if (i < 0) return;
  state.userPlaylists.splice(i, 1);
  savePlaylists();
}

// ---------- popover: tambah ke playlist ----------
let plTargetId = null;
let suppressClose = false;
function openPlMenu(trackId, anchor) {
  plTargetId = trackId;
  const listEl = $("plList");
  listEl.innerHTML = `
    <button type="button" class="pl-item act" data-act="play-next">
      <svg aria-hidden="true" viewBox="0 0 24 24" class="ic"><path d="M4 5v14l9-7zM14 5v14h3V5z"/></svg>
      Putar berikutnya
    </button>
    ${state.userPlaylists.length
      ? state.userPlaylists.map(p => `<button type="button" class="pl-item" data-pl="${esc(p.id)}">${esc(p.title)}</button>`).join("")
      : `<div class="pl-empty">Belum ada playlist.</div>`}`;
  const m = $("plMenu");
  m.hidden = false;
  const r = anchor.getBoundingClientRect();
  const left = Math.min(r.left, window.innerWidth - 210);
  m.style.top = (r.bottom + 6) + "px";
  m.style.left = Math.max(8, left) + "px";
}
function closePlMenu() { $("plMenu").hidden = true; plTargetId = null; }
document.addEventListener("click", (e) => {
  if (suppressClose) { suppressClose = false; return; }
  const m = $("plMenu");
  if (!m || m.hidden) return;
  if (!m.contains(e.target)) { closePlMenu(); return; }
  const act = e.target.closest("[data-act]");
  if (act && act.dataset.act === "play-next") { playNext(plTargetId); closePlMenu(); return; }
  const item = e.target.closest("[data-pl]");
  if (item) { addToPlaylist(item.dataset.pl, plTargetId); closePlMenu(); return; }
  if (e.target.id === "plCreate") {
    const name = prompt("Nama playlist baru:");
    if (name && name.trim()) {
      const pl = createPlaylist(name.trim());
      addToPlaylist(pl.id, plTargetId);
    }
    closePlMenu();
  }
});

// ---------- player UI ----------
let seekDragging = false;
function renderPlayer() {
  syncHistory();
  const t = player.current();
  $("pbTitle").textContent = t ? t.title : "Belum ada lagu";
  $("pbArtist").textContent = t ? (t.artist || "") : "";
  const art = $("pbArt");
  if (t) art.style.cssText = coverStyle(t.seed || 1234);
  else art.style.background = "var(--surface3)";

  document.body.classList.toggle("playing", player.playing);
  $("playBtn").setAttribute("aria-label", player.playing ? "Jeda" : "Putar");

  const dur = player.getDuration();
  const el = player.getElapsed();
  $("curTime").textContent = fmtTime(el);
  $("durTime").textContent = fmtTime(dur);
  $("seek").max = dur > 0 ? Math.round(dur) : 100;
  if (!seekDragging) $("seek").value = dur > 0 ? Math.min(el, dur) : 0;

  $("shuffleBtn").classList.toggle("liked", player.shuffle);
  $("repeatBtn").classList.toggle("liked", player.repeat !== "off");
  $("repeatBtn").setAttribute("aria-label",
    player.repeat === "off" ? "Ulangi" : player.repeat === "all" ? "Ulangi semua (aktif)" : "Ulangi satu (aktif)");
  $("likeBtn").classList.toggle("liked", t ? state.likes.has(t.id) : false);
  $("vol").value = Math.round(player.volume * 100);
  updateSleepUI();
  renderQueue();
}

// ---------- kontrol player (DOM) ----------
$("playBtn").addEventListener("click", () => player.toggle());
$("nextBtn").addEventListener("click", () => player.next());
$("prevBtn").addEventListener("click", () => player.prev());
$("shuffleBtn").addEventListener("click", () => player.toggleShuffle());
$("repeatBtn").addEventListener("click", () => player.cycleRepeat());
$("likeBtn").addEventListener("click", () => {
  const t = player.current(); if (!t) return;
  toggleLike(t.id);
});
$("seek").addEventListener("pointerdown", () => { seekDragging = true; });
$("seek").addEventListener("input", (e) => player.seekFrac(e.target.value / Number($("seek").max || 100)));
document.addEventListener("pointerup", () => { seekDragging = false; });
$("vol").addEventListener("input", (e) => player.setVolume(e.target.value / 100));

document.addEventListener("keydown", (e) => {
  if (e.code !== "Space") return;
  const ae = document.activeElement;
  const isInteractive = ae && /^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(ae.tagName);
  const inActionRow = ae && ae.closest && ae.closest("[data-action]");
  if (isInteractive || inActionRow) return;
  e.preventDefault();
  player.toggle();
});

// ---------- antrean / drawer ----------
const drawer = $("queueDrawer");
function renderQueue() {
  if (!drawer || drawer.hidden) return;
  const listEl = $("qList");
  if (!listEl) return;
  const q = player.getQueue();
  const cur = player.index;
  if (!q.length) { listEl.innerHTML = `<div class="placeholder"><p>Antrean kosong.</p></div>`; return; }
  listEl.innerHTML = q.map((t, i) => `
    <div class="q-row ${i === cur ? "cur" : ""}">
      <span class="q-num">${i === cur ? "▶" : i + 1}</span>
      <div class="q-info"><div class="q-title">${esc(t.title)}</div><div class="q-artist">${esc(t.artist || "")}</div></div>
      <button type="button" class="icon-btn mini" data-qa="jump" data-i="${i}" aria-label="Putar dari sini"><svg aria-hidden="true" viewBox="0 0 24 24" class="ic"><path d="M8 5v14l11-7z"/></svg></button>
      <button type="button" class="icon-btn mini" data-qa="remove" data-i="${i}" aria-label="Hapus dari antrean"><svg aria-hidden="true" viewBox="0 0 24 24" class="ic"><path d="M6 6h12v2H6zM9 4h6v2H9zM8 9h2v8H8zM14 9h2v8h-2z"/></svg></button>
    </div>`).join("");
  $("xfade").classList.toggle("liked", player.crossfade);
  $("apay").classList.toggle("liked", player.autoplay);
}

$("queueBtn").addEventListener("click", () => {
  drawer.hidden = !drawer.hidden;
  if (!drawer.hidden) renderQueue();
});
$("qClose").addEventListener("click", () => { drawer.hidden = true; });
drawer.addEventListener("click", (e) => {
  const b = e.target.closest("[data-qa]");
  if (!b) return;
  const i = Number(b.dataset.i);
  if (b.dataset.qa === "jump") player.jumpTo(i);
  else player.removeTrack(i);
  renderQueue();
});
$("xfade").addEventListener("click", () => {
  player.toggleCrossfade();
  $("xfade").classList.toggle("liked", player.crossfade);
  toast(player.crossfade ? "Crossfade aktif" : "Crossfade nonaktif");
});
$("apay").addEventListener("click", () => {
  player.autoplay = !player.autoplay;
  player._savePrefs();
  $("apay").classList.toggle("liked", player.autoplay);
  toast(player.autoplay ? "Autoplay aktif" : "Autoplay nonaktif");
});

// ---------- sleep timer ----------
function updateSleepUI() {
  const btn = $("sleepBtn");
  const badge = $("sleepBadge");
  if (!btn || !badge) return;
  if (player.sleepRemain > 0) {
    btn.classList.add("liked");
    const m = Math.ceil(player.sleepRemain / 60);
    badge.textContent = m;
    btn.setAttribute("aria-label", `Tidur otomatis aktif · ${m} mnt tersisa`);
  } else {
    btn.classList.remove("liked");
    badge.textContent = "";
    btn.setAttribute("aria-label", "Sleep timer");
  }
}
let sleepPreset = 15;
$("sleepBtn").addEventListener("click", () => {
  if (player.sleepRemain > 0) { player.clearSleepTimer(); toast("Sleep timer dimatikan"); return; }
  player.setSleepTimer(sleepPreset);
  toast(`Sleep timer ${sleepPreset} menit`);
  sleepPreset = sleepPreset === 15 ? 30 : sleepPreset === 30 ? 60 : 15;
});

// ---------- lirik ----------
const lyrPanel = $("lyricsPanel");
let lyrTimer = null;
$("lyricsBtn").addEventListener("click", async () => {
  const willOpen = lyrPanel.hidden;
  lyrPanel.hidden = !willOpen;
  if (!willOpen) { clearInterval(lyrTimer); return; }
  const t = player.current();
  if (!t) { $("lyrBody").innerHTML = `<p>Belum ada lagu diputar.</p>`; return; }
  $("lyrBody").innerHTML = `<div class="spin" role="status" aria-label="Mencari lirik"></div>`;
  const url = `https://lrclib.net/api/get?artist_name=${encodeURIComponent(t.artist || "")}&track_name=${encodeURIComponent(t.title)}`;
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error("status " + res.status);
    const d = await res.json();
    if (d && d.syncedLyrics) {
      const lines = parseLrc(d.syncedLyrics);
      $("lyrBody").innerHTML = lines.map((l, i) => `<p class="lyr-line" data-i="${i}" data-t="${l.t}">${esc(l.text || " ")}</p>`).join("");
      clearInterval(lyrTimer);
      const sync = () => {
        const el = player.getElapsed() * 1000;
        document.querySelectorAll(".lyr-line").forEach(p => p.classList.toggle("active", el >= Number(p.dataset.t) && el < Number(p.dataset.t) + 6000));
      };
      sync();
      lyrTimer = setInterval(sync, 500);
    } else {
      $("lyrBody").innerHTML = `<p>Lirik tidak ditemukan untuk lagu ini.</p>`;
    }
  } catch (e) {
    $("lyrBody").innerHTML = `<p>Gagal memuat lirik. Cek koneksi internet.</p>`;
  }
});
$("lyrClose").addEventListener("click", () => { lyrPanel.hidden = true; clearInterval(lyrTimer); });
function parseLrc(src) {
  return src.split("\n").map(line => {
    const m = line.match(/\[(\d+):(\d+)(?:\.(\d+))?\]\s*(.*)/);
    if (!m) return null;
    const t = Number(m[1]) * 60000 + Number(m[2]) * 1000 + Number(m[3] || "0") * 10;
    return { t, text: m[4] };
  }).filter(Boolean);
}

// ---------- tambah musik lokal ----------
$("addLocalBtn").addEventListener("click", () => $("fileInput").click());
$("fileInput").addEventListener("change", (e) => {
  const files = [...e.target.files].filter(f => f.type.startsWith("audio/"));
  if (!files.length) { toast("Tidak ada file audio yang valid"); return; }
  files.forEach((f, i) => {
    while (state.localTracks.length >= MAX_LOCAL_TRACKS) {
      const evicted = state.localTracks.shift();
      if (evicted && localUrls.has(evicted.src)) {
        const inUse = player.current()?.src === evicted.src || player.queue.some((q) => q.src === evicted.src);
        if (!inUse) { localUrls.delete(evicted.src); URL.revokeObjectURL(evicted.src); }
      }
    }
    const src = URL.createObjectURL(f);
    localUrls.add(src);
    state.localTracks.push({
      id: `local_${Date.now()}_${i}`,
      title: f.name.replace(/\.[^.]+$/, ""),
      artist: "File lokal",
      src,
      dur: 0,
      seed: 1,
    });
  });
  e.target.value = "";
  toast(`${files.length} file musik ditambahkan`);
  if (parseRoute().base === "library") render();
});

// ---------- inisialisasi ----------
window.addEventListener("hashchange", render);
window.addEventListener("load", () => {
  render();
  renderPlayer();
});
