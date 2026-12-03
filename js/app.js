// ============================================================
// Spotifree - aplikasi utama
// Router hash, render view, kontrol pemutar, persisten lokal.
// ============================================================
import { CATALOG, fetchMusicTracks, defaultPlaylistTracks, localTracks, coverStyle, initials, fmtTime, shuffle } from "./data.js";
import { Player } from "./audio.js";

const $ = (id) => document.getElementById(id);

// cache lagu yang pernah di-fetch, agar klik/href bisa resolve
const trackCache = new Map();
function cacheTracks(list) { list.forEach(t => trackCache.set(t.id, t)); return list; }

// ---------- state & persisten ----------
function loadJSON(key, def) {
  try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : def; } catch { return def; }
}
// Normalisasi sf_likes: array lama (id string) atau baru (objek track).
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
const localUrls = new Set(); // blob URL hasil createObjectURL → di-revoke saat evicted
const saveLikes = () => localStorage.setItem("sf_likes", JSON.stringify([...state.likes.values()]));
const savePlaylists = () => localStorage.setItem("sf_playlists", JSON.stringify(state.userPlaylists));

// Resolusi lagu disukai → objek track lengkap (cache dulu, lalu meta tersimpan).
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

// Cover gambar gagal → sembunyikan (biar gradien fallback terlihat). Capture-phase
// menghindari inline onerror yang diblokir CSP di Electron.
document.addEventListener("error", (e) => {
  const el = e.target;
  if (el && el.tagName === "IMG") el.style.display = "none";
}, true);

function coverHTML(seed, extra = "") {
  return `<div class="cover ${extra}" style="${coverStyle(seed)}">${initials("SF")}</div>`;
}

// track saat ini utk highlight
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
  view.innerHTML = `<div class="spin" role="status" aria-label="Memuat"></div>`;
  syncNav(base);
  try {
    const html = await fn(param);
    if (token !== renderToken) return; // sudah ada render baru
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
function tracklistHTML(tracks, ctxAction) {
  return `<div class="tracklist" role="listbox" aria-label="Daftar lagu">` +
    tracks.map((t, i) => {
      return `<div class="track ${isCurrent(t.id) ? "play" : ""}" role="option" tabindex="0" data-action="${ctxAction}" data-index="${i}">
        <span class="track-num">${i + 1}</span>
        <div class="track-info">
          <div class="track-title">${esc(t.title)}</div>
          <div class="track-artist">${esc(t.artist || "")}</div>
        </div>
        <button type="button" class="icon-btn like-inline ${state.likes.has(t.id) ? "liked" : ""}" data-action="like" data-id="${esc(t.id)}" aria-label="${state.likes.has(t.id) ? "Batal sukai" : "Sukai"}">
          <svg aria-hidden="true" viewBox="0 0 24 24" class="ic"><path d="M12 21s-7.5-4.8-10-8.5C.5 9.6 1.9 6 5 6c2 0 3.4 1.2 4 2.4C9.6 7.2 11 6 13 6c3.1 0 4.5 3.6 3 6.5C18.5 16.2 12 21 12 21z"/></svg>
        </button>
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

// ---------- views ----------
async function homeView() {
  // cache dulu agar card #/track/{id} bisa di-resolve di trackView.
  const [chill, newRel] = await Promise.all([fetchMusicTracks("chill"), fetchMusicTracks("new releases")]);
  let recentTracks = cacheTracks(chill);
  if (!recentTracks.length) recentTracks = cacheTracks(localTracks("")); // offline → katalog lokal
  const madePlaylists = CATALOG.playlists;
  let releases = cacheTracks(newRel);
  if (!releases.length) releases = cacheTracks(shuffle(localTracks("")));

  return `
    <div class="page-head">
      <h1>Selamat datang</h1>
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
    ${section("Baru Dilihat", `<div class="grid wide">${recentTracks.slice(0, 6).map(t => {
      return `<a class="card" href="#/track/${esc(t.id)}">
        <div class="cover" style="${coverStyle(t.seed)}">${t.cover ? `<img src="${esc(t.cover)}" alt="${esc(t.title)}">` : initials("SF")}</div>
        <div class="card-title">${esc(t.title)}</div>
        <div class="card-sub">${esc(t.artist)}</div></a>`;
    }).join("")}</div>`)}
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
    ${section("Rilisan Terbaru", `<div class="grid">${releases.slice(0, 6).map(al => {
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
  // fallback offline: kalau kategori tak punya track, tampilkan semua katalog lokal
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
    ...state.userPlaylists.filter(p => p && p.id), // skip entri korup dari localStorage
  ];
  return `
    <div class="page-head"><h1>Koleksi</h1></div>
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
    return detailPage({ kind: "Playlist", title: pl.title, sub: pl.desc || `${tracks.length} lagu`, tracks });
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
  const { kind, title, sub, tracks, coverSeed, coverGrad } = opt;
  const cover = coverGrad
    ? `<div class="cover" style="background:${coverGrad}">${initials(title)}</div>`
    : `${coverHTML(coverSeed, "")}`;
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
        </div>
      </div>
    </div>
    ${tracklistHTML(tracks, "context")}
    ${!tracks.length ? emptyState("Belum ada lagu di sini") : ""}
  `;
}

function emptyState(msg) {
  return `<div class="placeholder"><p>${esc(msg)}</p></div>`;
}

// ---------- pencarian (API) ----------
let searchTimer;
let searchToken = 0; // token anti-race: hasil basi tidak menimpa hasil terbaru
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
    if (myToken !== searchToken) return; // sudah ada pencarian lebih baru
    state.searchResults = tracks;
    if (!$("searchResults")) return; // sudah pindah view
    $("searchResults").innerHTML = tracks.length
      ? section("Hasil Pencarian", tracklistHTML(tracks, "search"))
      : emptyState(`Tidak ada hasil untuk "${q}". Coba kata lain.`);
  }, 350);
}
document.addEventListener("input", (e) => { if (e.target.id === "q") doSearch(e.target.value); });

// ---------- event delegation: view ----------
$("view").addEventListener("click", (e) => {
  const target = e.target.closest("[data-action]");
  if (!target) return;
  if (target.dataset.action === "like") {
    toggleLike(target.dataset.id, target);
    return;
  }
  playContextTrackList(Number(target.dataset.index || 0));
});

// keyboard: Enter/Space pada baris lagu / tombol like
$("view").addEventListener("keydown", (e) => {
  const isEnter = e.key === "Enter";
  const isSpace = e.key === " " && document.activeElement === e.target;
  if (!isEnter && !isSpace) return;
  const t = e.target.closest("[data-action]");
  if (!t) return;
  e.preventDefault();
  if (t.dataset.action === "like") { toggleLike(t.dataset.id, t); return; }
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

// ---------- player UI ----------
let seekDragging = false; // jangan timpa slider saat pengguna menyeret
function renderPlayer() {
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

// spasi utk play/pause (kecuali di input)
document.addEventListener("keydown", (e) => {
  if (e.code !== "Space") return;
  const ae = document.activeElement;
  const isInteractive = ae && /^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(ae.tagName);
  const inActionRow = ae && ae.closest && ae.closest("[data-action]");
  if (isInteractive || inActionRow) return;
  e.preventDefault();
  player.toggle();
});

// ---------- tambah musik lokal ----------
$("addLocalBtn").addEventListener("click", () => $("fileInput").click());
$("fileInput").addEventListener("change", (e) => {
  const files = [...e.target.files].filter(f => f.type.startsWith("audio/"));
  if (!files.length) { toast("Tidak ada file audio yang valid"); return; }
  files.forEach((f, i) => {
    while (state.localTracks.length >= MAX_LOCAL_TRACKS) {
      const evicted = state.localTracks.shift();
      if (evicted && localUrls.has(evicted.src)) {
        // jangan revoke blob yang masih diputar/di-antrian (bikin freeze)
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
// module di akhir body selalu dieksekusi sebelum event load → cukup satu init.
window.addEventListener("load", () => {
  render();
  renderPlayer();
});
