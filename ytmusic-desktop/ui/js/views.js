// views.js — rendering for home / search / library / collections / artists.
import { store, playSong, playQueue, playAt, fmt, startRadio } from './player.js';
import { isOnline, buildLocalSongs, searchLocal, localHomeShelves, catalogInfo } from './offline.js';

const view = document.getElementById('view');
const cardKind = (c) => c.kind;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function cardSection(shelf) {
  const cards = (shelf.cards || []).map((c) => {
    const img = c.thumb ? `<img class="card-img${c.kind === 'artist' ? ' round' : ''}" src="${esc(c.thumb)}" alt="" loading="lazy">` : `<div class="card-img"></div>`;
    const idAttr = c.id.replace(/^VL/, '');
    const songAttr = encodeURIComponent(JSON.stringify(c.song || {}));
    return `<div class="card" data-kind="${c.kind}" data-id="${idAttr}" data-song="${songAttr}" title="${esc(c.title)}">${img}<div class="card-title">${esc(c.title)}</div><div class="card-sub">${esc(c.subtitle || '')}</div><span class="card-play" aria-hidden="true"></span></div>`;
  }).join('');
  return `<section class="section"><h2 class="section-title">${esc(shelf.title)}</h2><div class="cards">${cards}</div></section>`;
}

function bindCards(root = view) {
  root.querySelectorAll('.card').forEach((el) => {
    el.addEventListener('click', () => {
      if (el.dataset.search) {
        return runSearch(el.dataset.search, el.dataset.kind === 'artist' ? 'artist' : 'album');
      }
      const kind = el.dataset.kind, id = el.dataset.id;
      if (kind === 'song' || kind === 'video') {
        let song;
        try { song = JSON.parse(decodeURIComponent(el.dataset.song || '')); } catch {}
        if (song && song.id) playSong(song, { force: true });
        return;
      }
      if (kind === 'album') return openCollection('album', id);
      if (kind === 'playlist') return openCollection('playlist', id);
      if (kind === 'artist') return openArtist(id);
    });
    el.addEventListener('contextmenu', (e) => {
      if (!el.dataset.song) return;
      let song;
      try { song = JSON.parse(decodeURIComponent(el.dataset.song || '')); } catch {}
      if (song) window.openCtx(e, song);
    });
  });
}

function durLabel(sec) {
  return Number.isFinite(sec) && sec > 0 ? fmt(sec) : '—';
}
function songRow(s, i, list) {
  return `<div class="row" data-i="${i}" title="${esc(s.title)}">
    <span class="idx">${i + 1}</span><span class="row-play" aria-hidden="true"></span>
    ${s.thumb ? `<img class="cov" src="${esc(s.thumb)}" alt="" loading="lazy">` : '<div class="cov"></div>'}
    <div class="t"><div class="tt">${esc(s.title)}</div><div class="ta">${esc(s.artist || '')}</div></div>
    <div class="al">${esc(s.album || '')}</div>
    <div class="du">${durLabel(s.duration)}</div>
  </div>`;
}
function bindRows(list, root = view) {
  if (!root) return;
  root.querySelectorAll('.row').forEach((el) => {
    el.addEventListener('click', () => playAt(list, Number(el.dataset.i)));
    el.addEventListener('contextmenu', (e) => {
      const s = list[Number(el.dataset.i)];
      if (s) window.openCtx(e, s);
    });
  });
}

// Buat satu section elements + binding lokal (menghindari re-bind silang shelf).
function makeSection(title) {
  const sec = document.createElement('section');
  sec.className = 'section';
  const h = document.createElement('h2');
  h.className = 'section-title';
  h.textContent = title;
  sec.appendChild(h);
  return sec;
}

// Katalog offline lengkap: riwayat/liked/playlist + unduhan + berkas lokal.
async function localCatalog() {
  const base = buildLocalSongs(store);
  const out = new Map(base.map((s) => [s.id, s]));
  const add = (s) => { if (s && s.id && !out.has(s.id)) out.set(s.id, s); };
  try { for (const d of await window.api.downloads()) add(d); } catch {}
  try { for (const f of JSON.parse(localStorage.getItem('localFiles') || '[]')) add(f); } catch {}
  return [...out.values()];
}

// Id lagu yang berasal dari playlist "kecualikan dari profil selera".
function excludedTasteIds() {
  const s = new Set();
  for (const p of loadPlaylists()) {
    if (p.excludeTaste) for (const x of p.songs || []) if (x?.id) s.add(x.id);
  }
  return s;
}

function homeRecents() {
  const blocked = excludedTasteIds();
  const seen = new Set(), rows = [];
  for (const h of store.history) {
    if (!h || !h.id || seen.has(h.id) || blocked.has(h.id)) continue;
    seen.add(h.id); rows.push(h);
    if (rows.length >= 8) break;
  }
  return rows;
}

// Daylist — rekomendasi berubah sesuai waktu & suasana hati (parity Spotify).
function daylistProfile() {
  const h = new Date().getHours();
  if (h >= 5 && h < 11) return { title: 'Daylist: Pagi yang berenergi', query: 'energik pagi' };
  if (h >= 11 && h < 15) return { title: 'Daylist: Siang fokus', query: 'fokus santai' };
  if (h >= 15 && h < 18) return { title: 'Daylist: Sore yang riang', query: 'ceria sore' };
  if (h >= 18 && h < 23) return { title: 'Daylist: Malam chilling', query: 'chill malam' };
  return { title: 'Daylist: Larut malam', query: 'mellow larut malam' };
}
async function daylistShelves() {
  const prof = daylistProfile();
  try {
    const r = await window.api.search(prof.query, 'song');
    const songs = (r.songs || []).slice(0, 10);
    if (!songs.length) return null;
    return { title: prof.title, songs };
  } catch { return null; }
}

// "Karena kamu dengar …" — konten personal dari top artis di riwayat.
async function forYouShelves() {
  const counts = new Map();
  for (const h of store.history) {
    if (!h || !h.artist) continue;
    const k = String(h.artist).trim();
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2);
  const sections = [];
  for (const [artist] of top) {
    try {
      const r = await window.api.search(artist, 'song');
      const songs = (r.songs || []).slice(0, 10);
      if (songs.length) sections.push({ artist, songs });
    } catch {}
  }
  return sections;
}

// Discover Weekly — 30 lagu baru dari artis favorit (dedup vs riwayat).
async function discoverWeekly() {
  const blocked = excludedTasteIds();
  const counts = new Map();
  for (const h of store.history) {
    if (!h || !h.artist) continue;
    const k = String(h.artist).trim();
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
  const heard = new Set(store.history.map((h) => h && h.id));
  const seen = new Set();
  const songs = [];
  for (const [artist] of top) {
    try {
      const r = await window.api.search(artist, 'song');
      for (const s of r.songs || []) {
        if (!s || !s.id || heard.has(s.id) || seen.has(s.id) || blocked.has(s.id)) continue;
        seen.add(s.id); songs.push(s);
        if (songs.length >= 30) break;
      }
    } catch {}
    if (songs.length >= 30) break;
  }
  return songs;
}

// Daily Mix — kelompokkan lagu disukai per artis (parity Spotify).
async function dailyMixShelves() {
  const blocked = excludedTasteIds();
  const liked = [...store.liked].map((id) => store.history.find((h) => h.id === id)).filter(Boolean);
  const byArtist = new Map();
  for (const s of liked) {
    if (!s?.artist || blocked.has(s.id)) continue;
    const k = String(s.artist).trim();
    if (!byArtist.has(k)) byArtist.set(k, []);
    if (byArtist.get(k).length < 8) byArtist.get(k).push(s);
  }
  const shelves = [...byArtist.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 3);
  return shelves.filter(([, s]) => s.length >= 2).map(([artist, songs]) => ({ artist, songs }));
}

let homeRenderSeq = 0;
// Dipanggil oleh setiap render halaman lain → membatalkan callback Beranda yang
// masih berjalan (mencegah shelf Beranda nyasar ke halaman lain / race render).
function leaveHome() { homeRenderSeq++; }
window.__leaveHome = leaveHome;

export function renderHome() {
  const token = ++homeRenderSeq;
  const alive = () => token === homeRenderSeq;
  view.innerHTML = '<div class="boot">Memuat Beranda…</div>';

  const renderOfflineHome = async () => {
    const songs = await localCatalog();
    if (!alive()) return;
    const shelves = localHomeShelves(store, songs);
    const info = catalogInfo(store, songs);
    view.innerHTML = `<h1 class="page-title">Beranda (Offline)</h1>
      <div class="sub" style="margin:0 0 12px;padding-left:2px">Mode offline · ${info.tracks} lagu · ${info.artists} artis</div>`
      + (shelves.length ? '' : '<div class="boot">Katalog lokal kosong. Putar/unduh lagu saat online untuk mengisi.</div>');
    for (const sh of shelves) {
      const sec = makeSection(sh.title);
      const rows = document.createElement('div');
      rows.className = 'rows';
      rows.innerHTML = sh.songs.map((s, i) => songRow(s, i, sh.songs)).join('');
      sec.appendChild(rows);
      view.appendChild(sec);
      bindRows(sh.songs, rows);
    }
  };

  if (!isOnline()) return renderOfflineHome();

  window.api.home().then((shelves) => {
    if (!alive()) return;
    const recents = homeRecents();
    view.innerHTML = `<h1 class="page-title">Beranda</h1>`;
    if (recents.length) {
      const sec = makeSection('Lanjutkan dengarkan');
      const rows = document.createElement('div');
      rows.className = 'rows';
      rows.innerHTML = recents.map((s, i) => songRow(s, i, recents)).join('');
      sec.appendChild(rows);
      view.appendChild(sec);
      bindRows(recents, rows);
    }
    for (const shelf of shelves) view.insertAdjacentHTML('beforeend', cardSection(shelf));
    bindCards();
    const addShelf = (title, songs) => {
      if (!alive()) return;
      const sec = makeSection(title);
      const rows = document.createElement('div');
      rows.className = 'rows';
      rows.innerHTML = songs.map((x, i) => songRow(x, i, songs)).join('');
      sec.appendChild(rows);
      view.appendChild(sec);
      bindRows(songs, rows);
    };
    daylistShelves().then((dl) => { if (dl && dl.songs.length) addShelf(dl.title, dl.songs); });
    dailyMixShelves().then((mixes) => { for (const m of mixes) addShelf('Daily Mix: ' + m.artist, m.songs); });
    forYouShelves().then((sections) => { for (const s of sections) addShelf('Karena kamu dengar ' + s.artist, s.songs); });
    discoverWeekly().then((songs) => { if (songs.length) addShelf('Discover Weekly', songs); });
  }).catch(() => { if (alive()) renderOfflineHome(); }); // offline / gagal jaringan → beranda katalog lokal
}

export async function openCollection(kind, id) {
  leaveHome();
  view.innerHTML = '<div class="boot">Memuat…</div>';
  if (!isOnline()) {
    const rows = (await localCatalog()).slice(0, 30);
    view.innerHTML = `<div class="boot" style="padding:8px 2px;text-align:left;color:var(--muted)">Mode offline — daftar lagu dari katalog lokal.</div>`
      + (rows.length ? `<section class="section"><div class="rows" id="artRows">${rows.map((s, i) => songRow(s, i, rows)).join('')}</div></section>` : '<div class="boot">Katalog kosong.</div>');
    bindRows(rows, view.querySelector('#artRows'));
    return;
  }
  const fn = kind === 'album' ? window.api.album : window.api.playlist;
  fn(id).then((c) => {
    window.__navPush?.(kind + ':' + id, () => openCollection(kind, id));
    const hero = `<div class="hero">${c.thumb ? `<img src="${esc(c.thumb)}" alt="">` : '<div style="width:180px;height:180px" class="card-img"></div>'}
      <div><h1>${esc(c.title)}</h1><div class="sub">${esc(c.subtitle || '')}</div><div class="sub">${c.songs.length} lagu</div></div>
      <button class="tab radio-btn" style="background:var(--accent);color:#000;font-weight:700;align-self:center">▶ Mulai Radio</button></div>`;
    view.innerHTML = hero + `<div class="rows" id="colRows">${c.songs.map((s, i) => songRow(s, i, c.songs)).join('')}</div>`;
    bindRows(c.songs, view.querySelector('#colRows'));
    const rb = view.querySelector('.radio-btn');
    if (rb) rb.addEventListener('click', () => { if (c.songs.length) startRadio(c.songs); });
  }).catch(async () => {
    // Offline: tampilkan katalog lokal lengkap (riwayat + unduhan + berkas lokal).
    const rows = (await localCatalog()).slice(0, 30);
    view.innerHTML = `<div class="boot" style="padding:8px 2px;text-align:left;color:var(--muted)">Mode offline — tidak bisa memuat koleksi dari jaringan.</div>`
      + (rows.length ? `<section class="section"><h2 class="section-title">Dari katalog lokal</h2><div class="rows" id="colLocRows">${rows.map((s, i) => songRow(s, i, rows)).join('')}</div></section>` : '');
    bindRows(rows, view.querySelector('#colLocRows'));
  });
}

export async function openArtist(id) {
  leaveHome();
  view.innerHTML = '<div class="boot">Memuat…</div>';
  if (!isOnline()) {
    const rows = (await localCatalog()).slice(0, 30);
    view.innerHTML = `<div class="boot" style="padding:8px 2px;text-align:left;color:var(--muted)">Mode offline — daftar lagu dari katalog lokal.</div>`
      + (rows.length ? `<section class="section"><div class="rows" id="artRows">${rows.map((s, i) => songRow(s, i, rows)).join('')}</div></section>` : '<div class="boot">Katalog kosong.</div>');
    bindRows(rows, view.querySelector('#artRows'));
    return;
  }
  window.api.artist(id).then((a) => {
    window.__navPush?.(id, () => openArtist(id));
    const followed = loadFollowedArtists();
    const isFollowed = followed.some((x) => String(x.id) === String(id));
    const hero = `<div class="hero">${a.thumb ? `<img class="round" src="${esc(a.thumb)}" alt="">` : '<div style="width:180px;height:180px;border-radius:50%" class="card-img"></div>'}
      <div><h1>${esc(a.name)}</h1><div class="sub">Artis</div></div>
      <div style="display:flex;gap:8px;align-items:center">
        <button class="tab save-btn" id="followArtist">${isFollowed ? '✓ Diikuti' : '＋ Ikuti'}</button>
        <button class="tab radio-btn" style="background:var(--accent);color:#000;font-weight:700">▶ Mulai Radio</button>
      </div></div>`;
    let html = hero;
    if (a.songs && a.songs.length) html += `<section class="section"><h2 class="section-title">Lagu populer</h2><div class="rows" id="artPopRows">${a.songs.map((s, i) => songRow(s, i, a.songs)).join('')}</div></section>`;
    html += (a.shelves || []).map(cardSection).join('');
    view.innerHTML = html;
    bindRows(a.songs || [], view.querySelector('#artPopRows'));
    bindCards();
    const rb = view.querySelector('.radio-btn');
    if (rb) rb.addEventListener('click', () => { if (a.songs && a.songs.length) startRadio(a.songs); });
    const fb = view.querySelector('#followArtist');
    fb.addEventListener('click', () => {
      const list = loadFollowedArtists();
      const idx = list.findIndex((x) => String(x.id) === String(id));
      if (idx >= 0) { list.splice(idx, 1); fb.textContent = '＋ Ikuti'; toast('Berhenti mengikuti'); }
      else { list.unshift({ id, kind: 'artist', title: a.name, subtitle: 'Artis', thumb: a.thumb }); fb.textContent = '✓ Diikuti'; toast('Mengikuti artis'); }
      saveFollowedArtists(list);
    });
  }).catch(async () => {
    const rows = (await localCatalog()).slice(0, 30);
    view.innerHTML = `<div class="boot" style="padding:8px 2px;text-align:left;color:var(--muted)">Mode offline — tidak bisa memuat artis dari jaringan.</div>`
      + (rows.length ? `<section class="section"><h2 class="section-title">Dari katalog lokal</h2><div class="rows" id="artLocRows">${rows.map((s, i) => songRow(s, i, rows)).join('')}</div></section>` : '');
    bindRows(rows, view.querySelector('#artLocRows'));
  });
}

function loadPlaylists() { try { return JSON.parse(localStorage.getItem('playlists') || '[]'); } catch { return []; } }
function savePlaylists(p) { localStorage.setItem('playlists', JSON.stringify(p.slice(0, 40))); }
function loadSavedAlbums() { try { return JSON.parse(localStorage.getItem('savedAlbums') || '[]'); } catch { return []; } }
function saveSavedAlbums(a) { localStorage.setItem('savedAlbums', JSON.stringify(a.slice(0, 100))); }
function loadFollowedArtists() { try { return JSON.parse(localStorage.getItem('followedArtists') || '[]'); } catch { return []; } }
function saveFollowedArtists(a) { localStorage.setItem('followedArtists', JSON.stringify(a.slice(0, 100))); }
function plCard(c) {
  return `<div class="card pl-card" data-pl="${c.id}">
    ${c.cover ? `<img class="card-img" src="${esc(c.cover)}" alt="" loading="lazy">` : '<div class="card-img"></div>'}
    <div class="card-title">${esc(c.name)}</div>
    <div class="card-sub">${(c.songs || []).length} lagu</div>
    <span class="card-play" aria-hidden="true"></span></div>`;
}

function createPlaylist(name) {
  const pls = loadPlaylists();
  pls.unshift({ id: 'p' + Date.now(), name, songs: [], created: true, matched: 0, total: 0, at: Date.now() });
  savePlaylists(pls);
}
function deletePlaylist(id) {
  savePlaylists(loadPlaylists().filter((p) => String(p.id) !== String(id)));
}
function openPlaylistDetail(pl) {
  const songs = pl.songs || [];
  const m = document.createElement('div');
  m.className = 'modal';
  m.innerHTML = `<div class="modal-card" style="max-height:70vh;overflow:auto">
    <h2 style="margin-bottom:8px">${esc(pl.name)}</h2>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">
      <button class="tab" id="plPlay" style="background:var(--accent);color:#000;font-weight:700">▶ Putar semua</button>
      <button class="tab" id="plRen">✎ Ganti nama</button>
      <button class="tab" id="plPin">📌 ${pl.pinned ? 'Pin aktif' : 'Pin'}</button>
      <button class="tab" id="plEx">⛔ ${pl.excludeTaste ? 'Taste: kecualikan' : 'Taste: ikut'}</button>
      <button class="tab" id="plDel">🗑 Hapus</button>
      <button class="tab" id="plClose">Tutup</button>
    </div>
    <input id="plSearch" type="text" placeholder="Cari di playlist…" autocomplete="off" style="width:100%;padding:8px 14px;border-radius:999px;border:0;background:#242424;color:var(--fg);font:inherit;outline:none;margin-bottom:10px">
    <select id="plSort" aria-label="Urutkan" style="padding:7px 12px;border-radius:999px;border:0;background:#242424;color:var(--fg);font:inherit;outline:none;margin-bottom:10px">
      <option value="order">Urutan asli</option>
      <option value="title">Judul (A-Z)</option>
      <option value="artist">Artis (A-Z)</option>
    </select>
    <div class="rows" id="plRows"></div></div>`;
  document.body.appendChild(m);
  const saveThis = (patch) => {
    savePlaylists(loadPlaylists().map((p) => String(p.id) === String(pl.id) ? { ...p, ...patch } : p));
  };
  const rowsEl = m.querySelector('#plRows'), q = m.querySelector('#plSearch'), sortEl = m.querySelector('#plSort');
  const renderRows = () => {
    const query = q.value.trim().toLowerCase();
    const vis = songs.filter((s) => !query
      || (s.title || '').toLowerCase().includes(query)
      || (s.artist || '').toLowerCase().includes(query));
    if (sortEl.value === 'title') vis.sort((a, b) => (a.title || '').localeCompare(b.title || ''));
    else if (sortEl.value === 'artist') vis.sort((a, b) => (a.artist || '').localeCompare(b.artist || ''));
    rowsEl.innerHTML = vis.length
      ? vis.map((s) => `<div class="row pl-row" data-song="${esc(JSON.stringify(s)).replace(/"/g, '&quot;')}">
          <div class="ttb"><div class="tt">${esc(s.title)}</div><div class="ta">${esc(s.artist || '')}</div></div>
          <span class="q-act q-x" data-act="rm" title="Hapus dari playlist">✕</span>
        </div>`).join('')
      : '<div class="boot">Kosong.</div>';
    rowsEl.querySelectorAll('.pl-row').forEach((el) => el.addEventListener('click', (e) => {
      if (e.target.closest('[data-act="rm"]')) return;
      let song; try { song = JSON.parse(el.dataset.song); } catch {}
      if (song) playSong(song, { force: true });
    }));
    rowsEl.querySelectorAll('[data-act="rm"]').forEach((b) => b.addEventListener('click', () => {
      const row = b.closest('.pl-row');
      let song; try { song = JSON.parse(row.dataset.song); } catch {}
      if (!song) return;
      const idx = songs.findIndex((x) => x.id === song.id);
      if (idx >= 0) songs.splice(idx, 1);
      saveThis({ songs, total: songs.length });
      renderRows();
    }));
  };
  q.addEventListener('input', renderRows);
  sortEl.addEventListener('change', renderRows);
  renderRows();
  m.querySelector('#plPlay').onclick = () => { if (songs.length) { playQueue(songs); toast(`Memutar "${pl.name}"`); } setTimeout(() => m.remove(), 400); };
  m.querySelector('#plRen').onclick = () => {
    const n = prompt('Nama baru:', pl.name);
    if (n && n.trim()) { saveThis({ name: n.trim() }); m.remove(); renderLibrary(); }
  };
  m.querySelector('#plPin').onclick = () => {
    saveThis({ pinned: !pl.pinned }); m.remove(); renderLibrary();
  };
  m.querySelector('#plEx').onclick = () => {
    saveThis({ excludeTaste: !pl.excludeTaste }); m.remove(); renderLibrary();
  };
  m.querySelector('#plDel').onclick = () => {
    if (confirm(`Hapus playlist "${pl.name}"?`)) { deletePlaylist(pl.id); m.remove(); renderLibrary(); }
  };
  m.querySelector('#plClose').onclick = () => m.remove();
}

function buildLiked() {
  const arr = [...store.liked].map((id) => store.history.find((h) => h.id === id)).filter(Boolean);
  const pos = new Map(store.history.map((h, i) => [h && h.id, i]));
  arr.sort((a, b) => (pos.get(a.id) ?? 1e9) - (pos.get(b.id) ?? 1e9));
  return arr;
}
function buildArtists(songs) {
  const m = new Map();
  for (const s of songs) {
    if (!s?.artist) continue;
    const k = String(s.artist).trim();
    if (!m.has(k)) m.set(k, { kind: 'artist', title: s.artist, subtitle: 'Artis', thumb: s.thumb });
  }
  return [...m.values()];
}
function buildAlbums(songs) {
  const m = new Map();
  for (const s of songs) {
    if (!s?.album) continue;
    const k = String(s.album + '|' + (s.artist || '')).trim();
    if (!m.has(k)) m.set(k, { kind: 'album', title: s.album, subtitle: s.artist || '', thumb: s.thumb });
  }
  return [...m.values()];
}
function cardFromLike(c) {
  const img = c.thumb
    ? `<img class="card-img${c.kind === 'artist' ? ' round' : ''}" src="${esc(c.thumb)}" alt="" loading="lazy">`
    : '<div class="card-img"></div>';
  return `<div class="card" data-kind="${c.kind}" data-search="${esc(c.title)}">${img}<div class="card-title">${esc(c.title)}</div><div class="card-sub">${esc(c.subtitle || '')}</div><span class="card-play" aria-hidden="true"></span></div>`;
}

export function renderLibrary() {
  leaveHome();
  const pls = loadPlaylists().sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));
  const likedSongs = buildLiked();
  const artists = buildArtists(likedSongs).concat(loadFollowedArtists());
  const albums = buildAlbums(likedSongs).concat(loadSavedAlbums());
  view.innerHTML = `
    <div class="libhead">
      <h1 class="page-title">Koleksi</h1>
      <div style="display:flex;gap:8px">
        <button class="tab" id="aiPlBtn" style="background:linear-gradient(90deg,#7b2ff7,#f107a3);color:#fff;font-weight:700">✨ AI Playlist</button>
        <button class="tab" id="newPlBtn" style="background:var(--accent);color:#000;font-weight:700">＋ Playlist baru</button>
        <button class="tab" id="importBtn" style="background:var(--accent);color:#000;font-weight:700">＋ Import playlist</button>
      </div></div>
    <div class="libbar">
      <input id="libQ" type="text" placeholder="Cari di Koleksi…" autocomplete="off">
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
        <select id="libSort" aria-label="Urutkan" style="padding:8px 12px;border-radius:999px;border:0;background:#242424;color:var(--fg);font:inherit;outline:none">
          <option value="recent">Terakhir diputar</option>
          <option value="title">Judul (A-Z)</option>
          <option value="artist">Artis (A-Z)</option>
        </select>
        <div class="tabs" id="libTabs">
        <button class="tab active" data-lib="all">Semua</button>
        <button class="tab" data-lib="playlists">Playlist</button>
        <button class="tab" data-lib="artists">Artis</button>
        <button class="tab" data-lib="albums">Album</button>
        <button class="tab" data-lib="songs">Lagu</button>
      </div></div></div>
    <div id="libBody"></div>`;
  const q = view.querySelector('#libQ'), sel = view.querySelector('#libSort'), body = view.querySelector('#libBody');
  let tab = 'all';
  const songRows = (list) => list.map((s, i) => songRow(s, i, list)).join('');
  const render = () => {
    const query = q.value.trim().toLowerCase();
    const pass = (s) => !query
      || (s.title || '').toLowerCase().includes(query)
      || (s.artist || '').toLowerCase().includes(query)
      || (s.album || '').toLowerCase().includes(query);
    const fLiked = likedSongs.filter(pass);
    if (sel.value === 'title') fLiked.sort((a, b) => (a.title || '').localeCompare(b.title || ''));
    else if (sel.value === 'artist') fLiked.sort((a, b) => (a.artist || '').localeCompare(b.artist || ''));
    const fPls = pls.filter((p) => (p.name || '').toLowerCase().includes(query));
    const fArt = artists.filter((a) => (a.title || '').toLowerCase().includes(query));
    const fAlb = albums.filter((a) => (a.title || '').toLowerCase().includes(query));
    let html = '';
    if (tab === 'all') {
      html += `<section class="section"><h2 class="section-title">Playlist (${pls.length})</h2><div class="cards">${fPls.map(plCard).join('')}</div></section>`;
      if (fAlb.length) html += `<section class="section"><h2 class="section-title">Album</h2><div class="cards">${fAlb.map(cardFromLike).join('')}</div></section>`;
      if (fArt.length) html += `<section class="section"><h2 class="section-title">Artis</h2><div class="cards">${fArt.map(cardFromLike).join('')}</div></section>`;
      html += `<section class="section"><h2 class="section-title">Lagu disukai (${fLiked.length})</h2><div class="rows">${songRows(fLiked)}</div></section>`;
    } else if (tab === 'playlists') {
      const likedCard = `<div class="card pl-card" data-liked="1"><div class="card-img" style="background:linear-gradient(135deg,#450af5,#c4efd9);display:flex;align-items:center;justify-content:center;font-size:32px;color:#fff">♥</div><div class="card-title">Lagu Disukai</div><div class="card-sub">${likedSongs.length} lagu</div><span class="card-play"></span></div>`;
      html = `<section class="section"><div class="cards">${likedCard}${fPls.map(plCard).join('')}</div></section>`;
      if (!fPls.length) html += '<div class="boot" style="padding:10px 0;text-align:left">Belum ada playlist. Klik <b>Playlist baru</b> atau <b>Import</b>.</div>';
    } else if (tab === 'artists') {
      html = fArt.length ? `<section class="section"><div class="cards">${fArt.map(cardFromLike).join('')}</div></section>` : '<div class="boot">Kosong.</div>';
    } else if (tab === 'albums') {
      html = fAlb.length ? `<section class="section"><div class="cards">${fAlb.map(cardFromLike).join('')}</div></section>` : '<div class="boot">Kosong.</div>';
    } else {
      html = fLiked.length
        ? `<section class="section"><button class="tab" id="playLiked" style="background:var(--accent);color:#000;font-weight:700;margin-bottom:10px">▶ Putar semua</button><div class="rows">${songRows(fLiked)}</div></section>`
        : '<div class="boot">Kosong.</div>';
    }
    body.innerHTML = html;
    bindRows(fLiked, body);
    bindCards();
    view.querySelectorAll('.pl-card').forEach((el) => el.addEventListener('click', () => {
      if (el.dataset.liked) {
        const songs = buildLiked();
        const m = document.createElement('div');
        m.className = 'modal';
        m.innerHTML = `<div class="modal-card" style="max-height:70vh;overflow:auto">
          <h2 style="margin-bottom:8px">♥ Lagu Disukai</h2>
          <button class="tab" id="lkPlay" style="background:var(--accent);color:#000;font-weight:700;margin-bottom:10px">▶ Putar semua</button>
          <div class="rows">${songs.length ? songs.map((s, i) => `<div class="row lk-row" data-i="${i}" title="${esc(s.title)}"><span class="idx">${i + 1}</span>${s.thumb ? `<img class="cov" src="${esc(s.thumb)}" alt="" loading="lazy">` : '<div class="cov"></div>'}<div class="t"><div class="tt">${esc(s.title)}</div><div class="ta">${esc(s.artist || '')}</div></div></div>`).join('') : '<div class="boot">Kosong.</div>'}</div></div>`;
        document.body.appendChild(m);
        m.addEventListener('click', (e) => { if (e.target === m) m.remove(); });
        m.querySelector('#lkPlay').onclick = () => { if (songs.length) { playQueue(songs); m.remove(); } };
        m.querySelectorAll('.lk-row').forEach((el) => el.addEventListener('click', () => { playAt(songs, Number(el.dataset.i)); }));
        return;
      }
      const c = pls.find((p) => String(p.id) === el.dataset.pl);
      if (c) openPlaylistDetail(c);
    }));
  };
  q.addEventListener('input', render);
  view.querySelectorAll('#libTabs .tab').forEach((t) => t.addEventListener('click', () => {
    tab = t.dataset.lib;
    view.querySelectorAll('#libTabs .tab').forEach((x) => x.classList.remove('active'));
    t.classList.add('active');
    render();
  }));
  sel.addEventListener('change', render);
  body.addEventListener('click', (e) => {
    if (e.target.closest('#playLiked')) {
      const q2 = q.value.trim().toLowerCase();
      let all = likedSongs.filter((s) => !q2
        || (s.title || '').toLowerCase().includes(q2)
        || (s.artist || '').toLowerCase().includes(q2)
        || (s.album || '').toLowerCase().includes(q2));
      if (sel.value === 'title') all.sort((a, b) => (a.title || '').localeCompare(b.title || ''));
      else if (sel.value === 'artist') all.sort((a, b) => (a.artist || '').localeCompare(b.artist || ''));
      if (all.length) { playQueue(all); toast(`Memutar ${all.length} lagu disukai`); }
    }
  });
  view.querySelector('#newPlBtn').addEventListener('click', () => {
    const n = prompt('Nama playlist baru:', '');
    if (n && n.trim()) { createPlaylist(n.trim()); renderLibrary(); }
  });
  view.querySelector('#importBtn').addEventListener('click', openImportModal);
  const aiBtn = view.querySelector('#aiPlBtn');
  if (aiBtn) aiBtn.addEventListener('click', () => {
    const prompt = window.prompt('AI Playlist — suasana hati / aktivitas?', 'chill senja');
    if (!prompt || !prompt.trim()) return;
    window.api.search(prompt.trim(), 'song').then((r) => {
      const songs = (r.songs || []).slice(0, 20);
      if (!songs.length) { toast('Tidak ditemukan lagu untuk itu'); return; }
      const pls = loadPlaylists();
      const name = 'AI: ' + prompt.trim().slice(0, 30);
      pls.unshift({ id: 'p' + Date.now(), name, songs, created: true, matched: 0, total: songs.length, at: Date.now() });
      savePlaylists(pls);
      toast(`AI Playlist dibuat: "${name}" (${songs.length} lagu)`);
      renderLibrary();
    }).catch(() => toast('Gagal membuat AI Playlist'));
  });
  render();
}

function openImportModal() {
  const m = document.createElement('div');
  m.className = 'modal';
  m.innerHTML = `<div class="modal-card">
    <h2 style="margin-bottom:8px">Import playlist Spotify</h2>
    <p style="color:var(--muted);font-size:13px;margin-bottom:14px">Tempel URL atau ID playlist/album Spotify. Tiap lagu dicocokkan ke YouTube Music.</p>
    <input id="impUrl" type="text" placeholder="https://open.spotify.com/playlist/..." autocomplete="off" style="width:100%;padding:10px 14px;border-radius:999px;border:0;background:#242424;color:var(--fg);font:inherit;outline:none">
    <div style="display:flex;gap:10px;margin-top:14px">
      <button class="tab" id="impGo" style="background:var(--accent);color:#000;font-weight:700">Import</button>
      <button class="tab" id="impCancel">Batal</button>
    </div>
    <div id="impStatus" style="margin-top:12px;font-size:13px;color:var(--muted)"></div>
  </div>`;
  document.body.appendChild(m);
  const inp = m.querySelector('#impUrl'), st = m.querySelector('#impStatus'), go = m.querySelector('#impGo');
  m.querySelector('#impCancel').onclick = () => m.remove();
  inp.focus();
  go.onclick = async () => {
    const url = inp.value.trim();
    if (!url) return;
    st.textContent = 'Membaca playlist…'; go.disabled = true;
    try {
      const r = await window.api.importPlaylist(url);
      if (!r) { st.textContent = 'Tidak dapat membaca link itu (pastikan link Spotify, bukan yang lain).'; go.disabled = false; return; }
      st.textContent = `“${r.name}”: ${r.matched}/${r.total} lagu cocok — disimpan.`;
      const pls = loadPlaylists();
      pls.unshift({ id: r.id, name: r.name, cover: r.cover, total: r.total, matched: r.matched, songs: r.songs, at: Date.now() });
      savePlaylists(pls);
      setTimeout(() => { m.remove(); renderLibrary(); }, 1000);
    } catch (e) {
      st.textContent = 'Gagal: ' + esc(String(e?.message || e).slice(0, 90)); go.disabled = false;
    }
  };
}

function dlRow(e, i, list, ready) {
  return `<div class="row" data-i="${i}" title="${esc(e.title)}">
    <span class="idx">${i + 1}</span><span class="row-play" aria-hidden="true"></span>
    ${e.thumb ? `<img class="cov" src="${esc(e.thumb)}" alt="" loading="lazy">` : '<div class="cov"></div>'}
    <div class="t"><div class="tt">${esc(e.title)}</div><div class="ta">${esc(e.artist || '')}</div></div>
    <div class="al">${ready ? '<span class="badge-ready">Siap offline</span>' : 'Tersimpan'}</div>
    ${!ready ? `<button class="dl-offline-btn" data-i="${i}" title="Siapkan offline">⬇</button>` : ''}
    <div class="du">${durLabel(e.duration)}</div>
  </div>`;
}

// Handler stabil untuk 'downloads-changed' — diregistrasi sekali per mount,
// dihapus dulu agar tidak menumpuk saat navigasi berulang ke Unduhan.
function onDownloadsChanged() {
  const body = document.querySelector('#dlBody');
  if (!body) return;
  body.innerHTML = '<div class="boot">Memuat…</div>';
  Promise.all([window.api.downloads(), (window.api.offlineReady ? window.api.offlineReady() : Promise.resolve([]))]).then(([list, readyIds]) => {
    const ready = new Set(readyIds || []);
    body.innerHTML = list.length
      ? `<div class="rows">${list.map((e, i) => dlRow(e, i, list, ready.has(e.id))).join('')}</div>`
      : '<div class="boot">Belum ada unduhan. Klik ikon ⬇ di playerbar untuk menyimpan lagu yang sedang diputar.</div>';
    body.querySelectorAll('.row').forEach((el) => el.addEventListener('click', () => {
      const e = list[Number(el.dataset.i)];
      if (e) playSong(e, { force: true });
    }));
  }).catch(() => { body.innerHTML = '<div class="boot">Gagal memuat.</div>'; });
}

// Wrapped — ringkasan setahun (dari riwayat putar sesi lokal).
export function renderWrapped() {
  leaveHome();
  const hist = store.history || [];
  const year = new Date().getFullYear();
  if (!hist.length) {
    view.innerHTML = `<h1 class="page-title">Wrapped ${year}</h1><div class="boot">Belum ada riwayat putar. Putar beberapa lagu dulu.</div>`;
    return;
  }
  const byArtist = new Map(); // artist -> count
  const byTrack = new Map();  // title|artist -> {title,artist,count}
  let plays = 0, dur = 0;
  for (const s of hist) {
    if (!s) continue;
    plays++;
    dur += Number(s.duration) || 0;
    const ar = (s.artist || '—').trim();
    byArtist.set(ar, (byArtist.get(ar) || 0) + 1);
    const key = (s.title || '') + '|' + ar;
    const cur = byTrack.get(key) || { title: s.title || '(untitled)', artist: ar, count: 0 };
    cur.count++; byTrack.set(key, cur);
  }
  const topArtists = [...byArtist.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const topTracks = [...byTrack.values()].sort((a, b) => b.count - a.count).slice(0, 8);
  view.innerHTML = `<h1 class="page-title">Wrapped ${year}</h1>
    <div class="hero" style="margin-bottom:16px"><div><h1 style="font-size:28px">${plays} putar</h1>
      <div class="sub">${Math.round(dur / 60)} menit diputar · ${hist.length} entri riwayat</div></div></div>
    <section class="section"><h2 class="section-title">Top Artis</h2><div class="rows">
      ${topArtists.map(([a, n]) => `<div class="row"><div class="t"><div class="tt">${esc(a)}</div><div class="ta">${n} putar</div></div></div>`).join('')}
    </div></section>
    <section class="section"><h2 class="section-title">Top Lagu</h2><div class="rows">
      ${topTracks.map((t) => `<div class="row"><div class="t"><div class="tt">${esc(t.title)}</div><div class="ta">${esc(t.artist)} · ${t.count}×</div></div></div>`).join('')}
    </div></section>`;
}

export function renderDownloads() {
  leaveHome();
  view.innerHTML = `<h1 class="page-title">Unduhan</h1>
    <section class="section"><h2 class="section-title">Cadangan Offline</h2><div id="offRecBody"><div class="boot" style="padding:10px 0;text-align:left">Memuat rekomendasi offline…</div></div></section>
    <section class="section"><h2 class="section-title">Lagu tersimpan</h2><div id="dlBody" class="boot">Memuat…</div></section>`;
  // Berkas lokal
  const localKey = 'localFiles';
  const loadLocal = () => { try { return JSON.parse(localStorage.getItem(localKey) || '[]'); } catch { return []; } };
  const saveLocal = (a) => localStorage.setItem(localKey, JSON.stringify(a.slice(0, 200)));
  const renderLocal = (list) => {
    const box = document.getElementById('localList');
    if (!box) return;
    if (!list.length) { box.className = 'boot'; box.style.padding = '10px 0'; box.style.textAlign = 'left'; box.textContent = 'Belum ada berkas lokal.'; return; }
    box.className = '';
    box.style.padding = '0';
    box.innerHTML = `<div class="rows">${list.map((f, i) => `<div class="row local-row" data-i="${i}" title="${esc(f.title)}"><span class="idx">${i + 1}</span><div class="cov" style="background:#2a2a2a">&nbsp;</div><div class="t"><div class="tt">${esc(f.title)}</div><div class="ta">${esc(f.artist || 'Lokal')}</div></div><span class="du" style="color:var(--muted)">Lokal</span></div>`).join('')}</div>`;
    box.querySelectorAll('.local-row').forEach((el) => el.addEventListener('click', () => {
      const f = list[Number(el.dataset.i)];
      if (f) { window.__locals = list; playQueue(list, Number(el.dataset.i)); }
    }));
  };
  const pb = document.querySelector('#pickLocal');
  if (pb) pb.addEventListener('click', async () => {
    try {
      const files = await window.api.pickLocalFiles();
      if (!files || !files.length) return;
      const list = loadLocal();
      for (const f of files) if (!list.some((x) => x.path === f.path)) list.push(f);
      saveLocal(list);
      renderLocal(list);
      toast(`Ditambah ${files.length} berkas lokal`);
    } catch { toast('Gagal memilih berkas'); }
  });
  renderLocal(loadLocal());

  window.removeEventListener('downloads-changed', onDownloadsChanged);
  window.addEventListener('downloads-changed', onDownloadsChanged);
  onDownloadsChanged();
  // Rekomendasi offline: lagu terunduh diurutkan (disukai > riwayat), bisa diputar tanpa internet.
  window.api.downloads().then((list) => {
    const body = document.getElementById('offRecBody');
    if (!body) return;
    const histPos = new Map((store.history || []).map((h, i) => [h && h.id, i]));
    const score = (e) => (store.liked.has(e.id) ? 1000 : 0) - (histPos.get(e.id) ?? 0);
    const recs = [...(list || [])].sort((a, b) => score(b) - score(a)).slice(0, 20);
    if (!recs.length) {
      body.innerHTML = '<div class="boot" style="padding:10px 0;text-align:left">Belum ada rekomendasi. Unduh lagu dulu untuk cadangan offline.</div>';
      return;
    }
    body.innerHTML = `<div style="margin-bottom:8px"><button class="tab" id="offPlayAll" style="background:var(--accent);color:#000;font-weight:700">▶ Putar semua offline</button></div>`
      + `<div class="rows">${recs.map((e, i) => dlRow(e, i, recs)).join('')}</div>`;
    body.querySelector('#offPlayAll')?.addEventListener('click', () => { if (recs.length) { playQueue(recs); toast(`Memutar ${recs.length} cadangan offline`); } });
    body.querySelectorAll('.row').forEach((el) => el.addEventListener('click', () => {
      const e = recs[Number(el.dataset.i)];
      if (e) playSong(e, { force: true });
    }));
  }).catch(() => {
    const body = document.getElementById('offRecBody');
    if (body) body.innerHTML = '<div class="boot">Gagal memuat rekomendasi.</div>';
  });
}

// --- search ---
export function renderSearch() {
  leaveHome();
  view.innerHTML = `<div class="searchbar"><input id="q" type="text" placeholder="Cari lagu, album, artis…" autocomplete="off"><div class="suggest" id="suggest" hidden></div></div>
    <div id="searchBody"></div>`;
  const q = view.querySelector('#q'), sg = view.querySelector('#suggest'), body = view.querySelector('#searchBody');
  let deb;
  q.addEventListener('input', () => {
    clearTimeout(deb);
    const v = q.value.trim();
    sg.hidden = !v;
    if (!v) { body.innerHTML = ''; return; }
    deb = setTimeout(() => {
      window.api.suggest(v).then((s) => {
        if (!v || q.value.trim() !== v) return;
        if (!s.queries.length && !s.items.length) { sg.hidden = true; return; }
        sg.innerHTML = '';
        for (const qq of s.queries) {
          const b = document.createElement('button');
          b.textContent = qq;
          b.addEventListener('click', () => { q.value = qq; runSearch(qq, 'all'); });
          sg.appendChild(b);
        }
        for (const it of s.items.slice(0, 8)) {
          const b = document.createElement('button');
          b.innerHTML = `<span>${esc(it.title)}</span><span class="s-sub">${esc(it.subtitle || it.kind)}</span>`;
          b.addEventListener('click', () => {
            if (it.song) playSong(it.song, { force: true });
            else if (it.kind === 'album') openCollection('album', it.id.replace(/^VL/, ''));
            else if (it.kind === 'playlist') openCollection('playlist', it.id.replace(/^VL/, ''));
            else if (it.kind === 'artist') openArtist(it.id);
          });
          sg.appendChild(b);
        }
      }).catch(() => { sg.hidden = true; });
    }, 260);
  });
  q.addEventListener('keydown', (e) => { if (e.key === 'Enter' && q.value.trim()) { sg.hidden = true; runSearch(q.value.trim(), 'all'); } });
  if (suggestOutside) document.removeEventListener('click', suggestOutside);
  suggestOutside = (e) => { if (!e.target.closest('.searchbar')) sg.hidden = true; };
  document.addEventListener('click', suggestOutside);
  document.getElementById('view').focus();
  q.focus();
}

let lastQuery = '';
let searchToken = 0;
let suggestOutside = null;
function loadSearchHistory() { try { return JSON.parse(localStorage.getItem('searchHist') || '[]'); } catch { return []; } }
function saveSearchHistory(q) {
  const h = loadSearchHistory().filter((x) => String(x).toLowerCase() !== String(q).toLowerCase());
  h.unshift(q);
  localStorage.setItem('searchHist', JSON.stringify(h.slice(0, 8)));
}
async function runSearch(query, kind) {
  lastQuery = query;
  const token = ++searchToken;
  if (!isOnline()) {
    // Offline: cari di katalog lokal.
    const body = document.querySelector('#searchBody');
    if (!body) return;
    const local = searchLocal(query, buildLocalSongs(store));
    body.innerHTML = `<div class="boot" style="padding:8px 2px;text-align:left;color:var(--muted)">Mode offline — hasil dari katalog lokal</div>`
      + (local.length ? `<div class="rows" id="offSearchRows">${local.map((s, i) => songRow(s, i, local)).join('')}</div>` : '<div class="boot">Tidak ditemukan di katalog lokal.</div>');
    bindRows(local, body);
    return;
  }
  const body = document.querySelector('#searchBody');
  const tabs = ['all', 'song', 'album', 'artist'];
  body.innerHTML = `<div class="tabs">${tabs.map((t) => `<button class="tab${t === kind ? ' active' : ''}" data-k="${t}">${t === 'all' ? 'Semua' : t === 'song' ? 'Lagu' : t === 'album' ? 'Album' : 'Artis'}</button>`).join('')}</div><div class="boot">Mencari…</div>`;
  body.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => runSearch(query, t.dataset.k)));
  try {
    const r = await window.api.search(query, kind);
    if (token !== searchToken) return; // stale response — render baru sudah jalan
    let html = `<div class="tabs">${tabs.map((t) => `<button class="tab${t === kind ? ' active' : ''}" data-k="${t}">${t === 'all' ? 'Semua' : t === 'song' ? 'Lagu' : t === 'album' ? 'Album' : 'Artis'}</button>`).join('')}</div>`;
    const append = (title, rows, list) => { if (rows.length) html += `<section class="section"><h2 class="section-title">${title}</h2><div class="rows">${rows.map((s, i) => songRow(s, i, list)).join('')}</div></section>`; };
    if (kind === 'all') {
      if (r.songs && r.songs.length) append('Lagu', r.songs, r.songs);
      if (r.videos && r.videos.length) append('Video', r.videos, r.videos);
      if (r.albums && r.albums.length) html += `<section class="section"><h2 class="section-title">Album</h2><div class="cards">${r.albums.map((c) => cardSection({ title: '', cards: [c] }).match(/<div class="card"[\s\S]*?<\/div><\/div>/)?.[0] || '').join('')}</div></section>`;
      if (r.artists && r.artists.length) html += `<section class="section"><h2 class="section-title">Artis</h2><div class="cards">${r.artists.map((c) => cardSection({ title: '', cards: [c] }).match(/<div class="card"[\s\S]*?<\/div><\/div>/)?.[0] || '').join('')}</div></section>`;
      if (!r.songs?.length && !r.videos?.length && !r.albums?.length && !r.artists?.length) html = '<div class="boot">Tidak ditemukan.</div>';
    } else if (kind === 'song') {
      append('Lagu', r.songs || [], r.songs || []);
      append('Video', r.videos || [], r.videos || []);
      if (!r.songs?.length && !r.videos?.length) html = '<div class="boot">Tidak ditemukan.</div>';
    } else if (kind === 'album') {
      const cards = r.albums || [];
      html += cards.length ? `<section class="section"><div class="cards">${cards.map((c) => cardSection({ title: '', cards: [c] }).match(/<div class="card"[\s\S]*?<\/div><\/div>/)?.[0] || '').join('')}</div></section>` : '<div class="boot">Tidak ditemukan.</div>';
    } else {
      const cards = r.artists || [];
      html += cards.length ? `<section class="section"><div class="cards">${cards.map((c) => cardSection({ title: '', cards: [c] }).match(/<div class="card"[\s\S]*?<\/div><\/div>/)?.[0] || '').join('')}</div></section>` : '<div class="boot">Tidak ditemukan.</div>';
    }
    body.innerHTML = html;
    body.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => runSearch(lastQuery, t.dataset.k)));
    // Bind rows per section so each row's index maps to its own list, not a
    // combined list (songs + videos concatenated would offset indices).
    body.querySelectorAll('.rows').forEach((rowsEl) => {
      const section = rowsEl.closest('.section');
      if (!section) return;
      const h = section.querySelector('.section-title')?.textContent || '';
      const list = h === 'Video' ? (r.videos || []) : (r.songs || []);
      if (list.length) {
        rowsEl.querySelectorAll('.row').forEach((el) => {
          el.addEventListener('click', () => playAt(list, Number(el.dataset.i)));
        });
      }
    });
    bindCards();
  } catch (e) {
    if (token !== searchToken) return;
    body.innerHTML = '<div class="boot">Gagal mencari.</div>';
  }
}

window.runSearch = (q, k) => runSearch(q, k);
