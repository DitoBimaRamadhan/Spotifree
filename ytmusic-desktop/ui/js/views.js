// views.js — rendering for home / search / library / collections / artists.
import { store, playSong, playQueue, playAt, fmt, startRadio } from './player.js';

const view = document.getElementById('view');
const cardKind = (c) => c.kind;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function cardSection(shelf) {
  const cards = (shelf.cards || []).map((c) => {
    const img = c.thumb ? `<img class="card-img${c.kind === 'artist' ? ' round' : ''}" src="${esc(c.thumb)}" alt="" loading="lazy">` : `<div class="card-img"></div>`;
    const idAttr = c.id.replace(/^VL/, '');
    return `<div class="card" data-kind="${c.kind}" data-id="${idAttr}" data-song='${JSON.stringify(c.song || {}).replace(/'/g, '&#39;')}' title="${esc(c.title)}">${img}<div class="card-title">${esc(c.title)}</div><div class="card-sub">${esc(c.subtitle || '')}</div><span class="card-play" aria-hidden="true"></span></div>`;
  }).join('');
  return `<section class="section"><h2 class="section-title">${esc(shelf.title)}</h2><div class="cards">${cards}</div></section>`;
}

function bindCards() {
  view.querySelectorAll('.card').forEach((el) => {
    el.addEventListener('click', () => {
      const kind = el.dataset.kind, id = el.dataset.id;
      if (kind === 'song' || kind === 'video') {
        let song;
        try { song = JSON.parse(el.dataset.song); } catch {}
        if (song && song.id) playSong(song, { force: true });
        return;
      }
      if (kind === 'album') return openCollection('album', id);
      if (kind === 'playlist') return openCollection('playlist', id);
      if (kind === 'artist') return openArtist(id);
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
function bindRows(list) {
  view.querySelectorAll('.row').forEach((el) => {
    el.addEventListener('click', () => playAt(list, Number(el.dataset.i)));
  });
}

export function renderHome() {
  view.innerHTML = '<div class="boot">Memuat Beranda…</div>';
  window.api.home().then((shelves) => {
    view.innerHTML = `<h1 class="page-title">Beranda</h1>` + shelves.map(cardSection).join('');
    bindCards();
  }).catch((e) => { view.innerHTML = `<div class="boot">Gagal memuat: ${esc(String(e?.message || e).slice(0, 100))}</div>`; });
}

export function openCollection(kind, id) {
  view.innerHTML = '<div class="boot">Memuat…</div>';
  const fn = kind === 'album' ? window.api.album : window.api.playlist;
  fn(id).then((c) => {
    const hero = `<div class="hero">${c.thumb ? `<img src="${esc(c.thumb)}" alt="">` : '<div style="width:180px;height:180px" class="card-img"></div>'}
      <div><h1>${esc(c.title)}</h1><div class="sub">${esc(c.subtitle || '')}</div><div class="sub">${c.songs.length} lagu</div></div>
      <button class="tab radio-btn" style="background:var(--accent);color:#000;font-weight:700;align-self:center">▶ Mulai Radio</button></div>`;
    view.innerHTML = hero + `<div class="rows">${c.songs.map((s, i) => songRow(s, i, c.songs)).join('')}</div>`;
    bindRows(c.songs);
    const rb = view.querySelector('.radio-btn');
    if (rb) rb.addEventListener('click', () => { if (c.songs.length) startRadio(c.songs); });
  }).catch((e) => { view.innerHTML = `<div class="boot">Gagal memuat: ${esc(String(e?.message || e).slice(0, 100))}</div>`; });
}

export function openArtist(id) {
  view.innerHTML = '<div class="boot">Memuat…</div>';
  window.api.artist(id).then((a) => {
    const hero = `<div class="hero">${a.thumb ? `<img class="round" src="${esc(a.thumb)}" alt="">` : '<div style="width:180px;height:180px;border-radius:50%" class="card-img"></div>'}
      <div><h1>${esc(a.name)}</h1><div class="sub">Artis</div></div>
      <button class="tab radio-btn" style="background:var(--accent);color:#000;font-weight:700;align-self:center">▶ Mulai Radio</button></div>`;
    let html = hero;
    if (a.songs && a.songs.length) html += `<section class="section"><h2 class="section-title">Lagu populer</h2><div class="rows">${a.songs.map((s, i) => songRow(s, i, a.songs)).join('')}</div></section>`;
    html += (a.shelves || []).map(cardSection).join('');
    view.innerHTML = html;
    bindRows(a.songs || []);
    bindCards();
    const rb = view.querySelector('.radio-btn');
    if (rb) rb.addEventListener('click', () => { if (a.songs && a.songs.length) startRadio(a.songs); });
  }).catch((e) => { view.innerHTML = `<div class="boot">Gagal memuat: ${esc(String(e?.message || e).slice(0, 100))}</div>`; });
}

function loadPlaylists() { try { return JSON.parse(localStorage.getItem('playlists') || '[]'); } catch { return []; } }
function savePlaylists(p) { localStorage.setItem('playlists', JSON.stringify(p.slice(0, 40))); }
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
  const rows = songs.length
    ? songs.map((s, i) => `<div class="row pl-row" data-i="${i}">
        <div class="ttb"><div class="tt">${esc(s.title)}</div><div class="ta">${esc(s.artist || '')}</div></div>
        <span class="q-act q-x" data-act="rm" title="Hapus dari playlist">✕</span>
      </div>`).join('')
    : '<div class="boot">Kosong.</div>';
  const m = document.createElement('div');
  m.className = 'modal';
  m.innerHTML = `<div class="modal-card" style="max-height:70vh;overflow:auto">
    <h2 style="margin-bottom:8px">${esc(pl.name)}</h2>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">
      <button class="tab" id="plPlay" style="background:var(--accent);color:#000;font-weight:700">▶ Putar semua</button>
      <button class="tab" id="plRen">✎ Ganti nama</button>
      <button class="tab" id="plDel">🗑 Hapus</button>
      <button class="tab" id="plClose">Tutup</button>
    </div>
    <div class="rows">${rows}</div></div>`;
  document.body.appendChild(m);
  const saveThis = (patch) => {
    savePlaylists(loadPlaylists().map((p) => String(p.id) === String(pl.id) ? { ...p, ...patch } : p));
  };
  m.querySelector('#plPlay').onclick = () => { if (songs.length) { playQueue(songs); toast(`Memutar "${pl.name}"`); } setTimeout(() => m.remove(), 400); };
  m.querySelector('#plRen').onclick = () => {
    const n = prompt('Nama baru:', pl.name);
    if (n && n.trim()) { saveThis({ name: n.trim() }); m.remove(); renderLibrary(); }
  };
  m.querySelector('#plDel').onclick = () => {
    if (confirm(`Hapus playlist "${pl.name}"?`)) { deletePlaylist(pl.id); m.remove(); renderLibrary(); }
  };
  m.querySelector('#plClose').onclick = () => m.remove();
  m.querySelectorAll('[data-act="rm"]').forEach((b) => b.addEventListener('click', () => {
    const i = Number(b.closest('.pl-row').dataset.i);
    songs.splice(i, 1);
    saveThis({ songs, total: songs.length });
    const next = loadPlaylists().find((p) => String(p.id) === String(pl.id));
    m.remove();
    if (next) openPlaylistDetail(next);
  }));
}

export function renderLibrary() {
  const liked = [...store.liked];
  const pls = loadPlaylists();
  view.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
      <h1 class="page-title">Koleksi</h1>
      <div style="display:flex;gap:8px">
        <button class="tab" id="newPlBtn" style="background:var(--accent);color:#000;font-weight:700">＋ Playlist baru</button>
        <button class="tab" id="importBtn" style="background:var(--accent);color:#000;font-weight:700">＋ Import playlist</button>
      </div></div>
    <section class="section"><h2 class="section-title">Playlist (${pls.length})</h2>
      ${pls.length ? `<div class="cards">${pls.map(plCard).join('')}</div>` : '<div class="boot" style="padding:14px;text-align:left;padding-left:0">Belum ada. Klik <b>Playlist baru</b> atau <b>Import</b> (link Spotify).</div>'}
    </section>
    <section class="section"><h2 class="section-title">Bawaan</h2>
      <div class="cards"><div class="card pl-card" id="offlineCard">
        <div class="card-img" style="background:linear-gradient(135deg,#1db954,#0f5c2e);display:flex;align-items:center;justify-content:center;font-size:34px;color:#fff">▸</div>
        <div class="card-title">Offline (demo)</div>
        <div class="card-sub">Lagu original bawaan, tanpa internet</div>
        <span class="card-play" aria-hidden="true"></span></div></div>
    </section>
    <div class="tabs"><button class="tab active" data-tab="liked">Disukai (${liked.length})</button><button class="tab" data-tab="history">Riwayat</button><button class="tab" id="clearHist" style="margin-left:auto">🗑 Hapus Riwayat</button></div>
    <div id="libBody"></div>`;
  let libTab = 'liked';
  view.querySelector('#offlineCard').addEventListener('click', async () => {
    try {
      const t = await window.api.offline();
      if (t && t.length) { playQueue(t); toast(`Memutar ${t.length} lagu offline`); }
      else toast('Audio offline tidak tersedia');
    } catch { toast('Gagal memuat audio offline'); }
  });
  view.querySelectorAll('.pl-card').forEach((el) => el.addEventListener('click', () => {
    const c = pls.find((p) => String(p.id) === el.dataset.pl);
    if (c) openPlaylistDetail(c);
  }));
  view.querySelector('#newPlBtn').addEventListener('click', () => {
    const n = prompt('Nama playlist baru:', '');
    if (n && n.trim()) { createPlaylist(n.trim()); renderLibrary(); }
  });
  view.querySelector('#importBtn').addEventListener('click', openImportModal);
  view.querySelector('#clearHist').addEventListener('click', () => {
    if (!confirm('Hapus semua riwayat putar?')) return;
    store.history = [];
    localStorage.setItem('history', '[]');
    renderLibrary();
  });
  const body = view.querySelector('#libBody');
  const show = (which) => {
    libTab = which;
    const rows = which === 'liked'
      ? liked.map((id) => store.history.find((h) => h.id === id)).filter(Boolean)
      : store.history;
    body.innerHTML = rows.length
      ? `<div class="rows">${rows.map((s, i) => songRow(s, i, rows)).join('')}</div>`
      : `<div class="boot">Kosong.</div>`;
    bindRows(rows);
  };
  show('liked');
  view.querySelectorAll('.tab[data-tab]').forEach((t) => t.addEventListener('click', () => {
    view.querySelectorAll('.tab[data-tab]').forEach((x) => x.classList.remove('active'));
    t.classList.add('active');
    show(t.dataset.tab);
  }));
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

function dlRow(e, i, list) {
  return `<div class="row" data-i="${i}" title="${esc(e.title)}">
    <span class="idx">${i + 1}</span><span class="row-play" aria-hidden="true"></span>
    ${e.thumb ? `<img class="cov" src="${esc(e.thumb)}" alt="" loading="lazy">` : '<div class="cov"></div>'}
    <div class="t"><div class="tt">${esc(e.title)}</div><div class="ta">${esc(e.artist || '')}</div></div>
    <div class="al">Tersimpan</div>
    <div class="du">${durLabel(e.duration)}</div>
  </div>`;
}

// Handler stabil untuk 'downloads-changed' — diregistrasi sekali per mount,
// dihapus dulu agar tidak menumpuk saat navigasi berulang ke Unduhan.
function onDownloadsChanged() {
  const body = document.querySelector('#dlBody');
  if (!body) return;
  body.innerHTML = '<div class="boot">Memuat…</div>';
  window.api.downloads().then((list) => {
    body.innerHTML = list.length
      ? `<div class="rows">${list.map((e, i) => dlRow(e, i, list)).join('')}</div>`
      : '<div class="boot">Belum ada unduhan. Klik ikon ⬇ di playerbar untuk menyimpan lagu yang sedang diputar.</div>';
    body.querySelectorAll('.row').forEach((el) => el.addEventListener('click', () => {
      const e = list[Number(el.dataset.i)];
      if (e) playSong(e, { force: true });
    }));
  }).catch(() => { body.innerHTML = '<div class="boot">Gagal memuat.</div>'; });
}

export function renderDownloads() {
  view.innerHTML = '<h1 class="page-title">Unduhan</h1><div class="boot" id="dlBody">Memuat…</div>';
  window.removeEventListener('downloads-changed', onDownloadsChanged);
  window.addEventListener('downloads-changed', onDownloadsChanged);
  onDownloadsChanged();
}

// --- search ---
export function renderSearch() {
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
async function runSearch(query, kind) {
  lastQuery = query;
  const token = ++searchToken;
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
