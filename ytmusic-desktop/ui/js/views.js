// views.js — rendering for home / search / library / collections / artists.
import { store, playSong, playQueue, playAt, fmt } from './player.js';

const view = document.getElementById('view');
const cardKind = (c) => c.kind;

function cardSection(shelf) {
  const cards = (shelf.cards || []).map((c) => {
    const img = c.thumb ? `<img class="card-img${c.kind === 'artist' ? ' round' : ''}" src="${c.thumb}" alt="" loading="lazy">` : `<div class="card-img"></div>`;
    const idAttr = c.id.replace(/^VL/, '');
    return `<div class="card" data-kind="${c.kind}" data-id="${idAttr}" data-song='${JSON.stringify(c.song || {}).replace(/'/g, '&#39;')}' title="${c.title}">${img}<div class="card-title">${c.title}</div><div class="card-sub">${c.subtitle || ''}</div><span class="card-play" aria-hidden="true"></span></div>`;
  }).join('');
  return `<section class="section"><h2 class="section-title">${shelf.title}</h2><div class="cards">${cards}</div></section>`;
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
  return `<div class="row" data-i="${i}" title="${s.title}">
    <span class="idx">${i + 1}</span><span class="row-play" aria-hidden="true"></span>
    ${s.thumb ? `<img class="cov" src="${s.thumb}" alt="" loading="lazy">` : '<div class="cov"></div>'}
    <div class="t"><div class="tt">${s.title}</div><div class="ta">${s.artist || ''}</div></div>
    <div class="al">${s.album || ''}</div>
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
  }).catch((e) => { view.innerHTML = `<div class="boot">Gagal memuat: ${String(e?.message || e).slice(0, 100)}</div>`; });
}

export function openCollection(kind, id) {
  view.innerHTML = '<div class="boot">Memuat…</div>';
  const fn = kind === 'album' ? window.api.album : window.api.playlist;
  fn(id).then((c) => {
    const hero = `<div class="hero">${c.thumb ? `<img src="${c.thumb}" alt="">` : '<div style="width:180px;height:180px" class="card-img"></div>'}
      <div><h1>${c.title}</h1><div class="sub">${c.subtitle || ''}</div><div class="sub">${c.songs.length} lagu</div></div></div>`;
    view.innerHTML = hero + `<div class="rows">${c.songs.map((s, i) => songRow(s, i, c.songs)).join('')}</div>`;
    bindRows(c.songs);
  }).catch((e) => { view.innerHTML = `<div class="boot">Gagal memuat: ${String(e?.message || e).slice(0, 100)}</div>`; });
}

export function openArtist(id) {
  view.innerHTML = '<div class="boot">Memuat…</div>';
  window.api.artist(id).then((a) => {
    const hero = `<div class="hero">${a.thumb ? `<img class="round" src="${a.thumb}" alt="">` : '<div style="width:180px;height:180px;border-radius:50%" class="card-img"></div>'}
      <div><h1>${a.name}</h1><div class="sub">Artis</div></div></div>`;
    let html = hero;
    if (a.songs && a.songs.length) html += `<section class="section"><h2 class="section-title">Lagu populer</h2><div class="rows">${a.songs.map((s, i) => songRow(s, i, a.songs)).join('')}</div></section>`;
    html += (a.shelves || []).map(cardSection).join('');
    view.innerHTML = html;
    bindRows(a.songs || []);
    bindCards();
  }).catch((e) => { view.innerHTML = `<div class="boot">Gagal memuat: ${String(e?.message || e).slice(0, 100)}</div>`; });
}

function loadPlaylists() { try { return JSON.parse(localStorage.getItem('playlists') || '[]'); } catch { return []; } }
function savePlaylists(p) { localStorage.setItem('playlists', JSON.stringify(p.slice(0, 40))); }
function plCard(c) {
  return `<div class="card pl-card" data-pl="${c.id}">
    ${c.cover ? `<img class="card-img" src="${c.cover}" alt="" loading="lazy">` : '<div class="card-img"></div>'}
    <div class="card-title">${c.name}</div>
    <div class="card-sub">${c.matched}/${c.total} lagu</div>
    <span class="card-play" aria-hidden="true"></span></div>`;
}

export function renderLibrary() {
  const liked = [...store.liked];
  const hist = store.history;
  const pls = loadPlaylists();
  view.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center">
      <h1 class="page-title">Koleksi</h1>
      <button class="tab" id="importBtn" style="background:var(--accent);color:#000;font-weight:700">＋ Import playlist</button></div>
    <section class="section"><h2 class="section-title">Playlist impor (${pls.length})</h2>
      ${pls.length ? `<div class="cards">${pls.map(plCard).join('')}</div>` : '<div class="boot" style="padding:14px;text-align:left;padding-left:0">Belum ada. Tempel link Spotify (playlist/album) lalu klik <b>Import</b>.</div>'}
    </section>
    <div class="tabs"><button class="tab active" data-tab="liked">Disukai (${liked.length})</button><button class="tab" data-tab="history">Riwayat</button></div>
    <div id="libBody"></div>`;
  view.querySelectorAll('.pl-card').forEach((el) => el.addEventListener('click', () => {
    const c = pls.find((p) => String(p.id) === el.dataset.pl);
    if (c && c.songs?.length) playQueue(c.songs);
  }));
  view.querySelector('#importBtn').addEventListener('click', openImportModal);
  const body = view.querySelector('#libBody');
  const show = (which) => {
    const rows = which === 'liked'
      ? liked.map((id) => hist.find((h) => h.id === id)).filter(Boolean)
      : hist;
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
      st.textContent = 'Gagal: ' + String(e?.message || e).slice(0, 90); go.disabled = false;
    }
  };
}

function dlRow(e, i, list) {
  return `<div class="row" data-i="${i}" title="${e.title}">
    <span class="idx">${i + 1}</span><span class="row-play" aria-hidden="true"></span>
    ${e.thumb ? `<img class="cov" src="${e.thumb}" alt="" loading="lazy">` : '<div class="cov"></div>'}
    <div class="t"><div class="tt">${e.title}</div><div class="ta">${e.artist || ''}</div></div>
    <div class="al">Tersimpan</div>
    <div class="du">${durLabel(e.duration)}</div>
  </div>`;
}

export function renderDownloads() {
  view.innerHTML = '<h1 class="page-title">Unduhan</h1><div class="boot" id="dlBody">Memuat…</div>';
  const body = view.querySelector('#dlBody');
  const load = () => {
    window.api.downloads().then((list) => {
      body.innerHTML = list.length
        ? `<div class="rows">${list.map((e, i) => dlRow(e, i, list)).join('')}</div>`
        : '<div class="boot">Belum ada unduhan. Klik ikon ⬇ di playerbar untuk menyimpan lagu yang sedang diputar.</div>';
      body.querySelectorAll('.row').forEach((el) => el.addEventListener('click', () => {
        const e = list[Number(el.dataset.i)];
        if (e) playSong(e, { force: true });
      }));
    }).catch(() => { body.innerHTML = '<div class="boot">Gagal memuat.</div>'; });
  };
  load();
  window.addEventListener('downloads-changed', load);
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
          b.innerHTML = `<span>${it.title}</span><span class="s-sub">${it.subtitle || it.kind}</span>`;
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
  document.addEventListener('click', (e) => { if (!e.target.closest('.searchbar')) sg.hidden = true; });
  document.getElementById('view').focus();
  q.focus();
}

let lastQuery = '';
async function runSearch(query, kind) {
  lastQuery = query;
  const body = document.querySelector('#searchBody');
  const tabs = ['all', 'song', 'album', 'artist'];
  body.innerHTML = `<div class="tabs">${tabs.map((t) => `<button class="tab${t === kind ? ' active' : ''}" data-k="${t}">${t === 'all' ? 'Semua' : t === 'song' ? 'Lagu' : t === 'album' ? 'Album' : 'Artis'}</button>`).join('')}</div><div class="boot">Mencari…</div>`;
  body.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => runSearch(query, t.dataset.k)));
  try {
    const r = await window.api.search(query, kind);
    let html = '<div class="tabs">' + body.querySelector('.tabs').outerHTML.replace(new RegExp('data-k="[^"]*"'), '') + '</div>';
    // rebuild tabs with current active
    html = `<div class="tabs">${tabs.map((t) => `<button class="tab${t === kind ? ' active' : ''}" data-k="${t}">${t === 'all' ? 'Semua' : t === 'song' ? 'Lagu' : t === 'album' ? 'Album' : 'Artis'}</button>`).join('')}</div>`;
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
    body.innerHTML = '<div class="boot">Gagal mencari.</div>';
  }
}
