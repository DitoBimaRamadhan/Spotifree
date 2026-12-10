// app.js — boot, routing, themes, ambient background, lyrics panel.
import { store, bindUI, fmt, playAt, moveQueue, removeFromQueue, clearQueue, playSong, next, prev, toggle, toggleShuffle, cycleRepeat } from './player.js';
import { renderHome, renderSearch, renderLibrary, renderDownloads, renderWrapped } from './views.js';

const view = document.getElementById('view');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ROUTES = { home: renderHome, search: renderSearch, library: renderLibrary, downloads: renderDownloads, wrapped: renderWrapped };
let currentRoute = null;

function setActive(route) {
  currentRoute = route;
  document.querySelectorAll('.nav-item[data-route]').forEach((b) => b.classList.toggle('active', b.dataset.route === route));
}

const TITLES = { home: 'Beranda', search: 'Cari', library: 'Koleksi', downloads: 'Unduhan', wrapped: 'Wrapped' };
function go(route) {
  window.__npClose?.();
  setActive(route);
  document.getElementById('tbTitle').textContent = TITLES[route] || 'Spotifree';
  (ROUTES[route] || renderHome)();
  window.__navPush?.(route, () => go(route));
}
window.goRoute = (r) => go(r);

// --- nav stack / tombol kembali ---
const navStack = [];
const backBtn = document.getElementById('tbBack');
function updateBack() { if (backBtn) backBtn.classList.toggle('active', navStack.length > 1); }
window.__navPush = (label, restore) => { navStack.push({ label, restore }); updateBack(); };
window.backNav = () => {
  if (navStack.length <= 1) return;
  navStack.pop();
  const prev = navStack[navStack.length - 1];
  if (prev) prev.restore();
  updateBack();
};
if (backBtn) backBtn.addEventListener('click', () => window.backNav());

// --- theme ---
function applyTheme(name) {
  document.documentElement.dataset.theme = name;
  localStorage.setItem('theme', name);
  document.querySelectorAll('#themeRow button').forEach((b) => b.classList.toggle('active', b.dataset.themeI === name));
}
function applyGlass(on) {
  document.documentElement.dataset.glass = on ? 'on' : 'off';
  const b = document.querySelector('#glassToggle');
  if (b) b.textContent = 'Glass: ' + (on ? 'On' : 'Off');
  localStorage.setItem('glass', on ? '1' : '0');
}

// --- ambient background (subtle animated gradient blobs) ---
const canvas = document.getElementById('ambient');
const ctx = canvas.getContext('2d');
let blobs = [];
function cssVar(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }
function remakeBlobs() {
  const w = canvas.width = innerWidth, h = canvas.height = innerHeight;
  const accent = cssVar('--accent') || '#1db954';
  const accent2 = cssVar('--accent2') || '#1ed760';
  const accent3 = cssVar('--muted') || '#b3b3b3';
  blobs = [
    { x: w * 0.18, y: h * 0.25, r: Math.max(w, h) * 0.55, c: accent, dx: 0.22, dy: 0.1 },
    { x: w * 0.85, y: h * 0.7, r: Math.max(w, h) * 0.5, c: accent2, dx: -0.18, dy: -0.08 },
    { x: w * 0.55, y: h * 0.9, r: Math.max(w, h) * 0.4, c: accent3, dx: 0.1, dy: -0.14 },
  ];
}
function frame() {
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'lighter'; // vivid additive glow
  for (const b of blobs) {
    b.x += b.dx; b.y += b.dy;
    if (b.x < -b.r || b.x > w + b.r) b.dx *= -1;
    if (b.y < -b.r || b.y > h + b.r) b.dy *= -1;
    const g = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.r);
    g.addColorStop(0, b.c + 'a8');
    g.addColorStop(0.5, b.c + '44');
    g.addColorStop(1, b.c + '00');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }
  ctx.globalCompositeOperation = 'source-over';
  requestAnimationFrame(frame);
}
addEventListener('resize', remakeBlobs);

// --- lyrics panel ---
const panel = document.getElementById('lyricsPanel');
const lyricsBody = document.getElementById('lyricsBody');
let lyricSong = null;
async function loadLyrics() {
  const s = store.current;
  if (!s) { lyricsBody.innerHTML = '<div class="lp-line">Putar lagu untuk lihat lirik.</div>'; return; }
  if (lyricSong === s.id && lyricsBody.dataset.ok) return;
  lyricSong = s.id;
  lyricsBody.innerHTML = '<div class="lp-line">Memuat lirik…</div>';
  delete lyricsBody.dataset.ok;
  try {
    const l = await window.api.lyrics(s.id);
    if (!l || !l.lines.length) { lyricsBody.innerHTML = '<div class="lp-line">Lirik tidak tersedia.</div>'; return; }
    lyricsBody.innerHTML = l.lines.map((ln, i) => `<div class="lp-line" data-i="${i}" data-t="${esc(ln.t ?? '')}">${esc(ln.text) || '&nbsp;'}</div>`).join('');
    lyricsBody.dataset.ok = '1';
    lyricsBody.dataset.synced = l.synced ? '1' : '0';
  } catch { lyricsBody.innerHTML = '<div class="lp-line">Lirik tidak tersedia.</div>'; }
}
function tickLyrics() {
  if (panel.classList.contains('open') && lyricsBody.dataset.synced === '1') {
    const t = document.getElementById('audio').currentTime;
    let active = -1;
    lyricsBody.querySelectorAll('[data-i]').forEach((el) => {
      const tt = Number(el.dataset.t);
      if (tt <= t) active = Number(el.dataset.i);
    });
    lyricsBody.querySelectorAll('.lp-line').forEach((el, i) => el.classList.toggle('active', i === active));
    const a = lyricsBody.querySelector('.lp-line.active');
    if (a) a.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
}
document.getElementById('audio').addEventListener('timeupdate', () => { if (store.current && store.current.id !== lyricSong) loadLyrics(); tickLyrics(); });

function saveCurrentToPlaylist(song) {
  const s = song || store.current;
  if (!s) { toast('Tidak ada lagu yang sedang diputar'); return; }
  let pls = [];
  try { pls = JSON.parse(localStorage.getItem('playlists') || '[]'); } catch {}
  const m = document.createElement('div');
  m.className = 'modal';
  let html = '<div class="modal-card"><h2 style="margin-bottom:8px">Simpan ke playlist</h2>';
  if (!pls.length) html += '<p style="color:var(--muted);font-size:13px">Belum ada playlist. Buat baru di bawah.</p>';
  else html += pls.map((p, i) => `<button class="tab pl-pick" style="display:block;width:100%;margin:4px 0;text-align:left" data-i="${i}">${esc(p.name)} (${(p.songs || []).length})</button>`).join('');
  html += '<button class="tab" id="plNew" style="background:var(--accent);color:#000;font-weight:700">＋ Playlist baru</button>';
  html += '<button class="tab" id="plCancel">Batal</button><div id="plStatus" style="font-size:13px;color:var(--muted)"></div></div>';
  m.innerHTML = html;
  document.body.appendChild(m);
  const st = m.querySelector('#plStatus');
  const done = (msg) => { st.textContent = msg; setTimeout(() => m.remove(), 900); };
  m.querySelectorAll('.pl-pick').forEach((b) => b.addEventListener('click', () => {
    const pl = pls[Number(b.dataset.i)];
    if (!pl) return;
    if (!pl.songs) pl.songs = [];
    if (pl.songs.some((x) => x.id === s.id)) { done('Sudah ada di playlist itu.'); return; }
    pl.songs.push(s); pl.total = pl.songs.length;
    localStorage.setItem('playlists', JSON.stringify(pls));
    done(`Disimpan ke "${pl.name}".`);
  }));
  const newBtn = m.querySelector('#plNew');
  if (newBtn) newBtn.addEventListener('click', () => {
    const name = prompt('Nama playlist baru:', '');
    if (!name || !name.trim()) return;
    pls.unshift({ id: 'p' + Date.now(), name: name.trim(), songs: [s], created: true, matched: 0, total: 1, at: Date.now() });
    localStorage.setItem('playlists', JSON.stringify(pls));
    done(`Playlist "${name.trim()}" dibuat + lagu disimpan.`);
  });
  m.querySelector('#plCancel').onclick = () => m.remove();
}

// --- right-click context menu (parity Spotify) ---
function closeCtx() { document.querySelector('.ctxmenu')?.remove(); }
function openCtx(e, song) {
  e.preventDefault();
  closeCtx();
  if (!song) return;
  const m = document.createElement('div');
  m.className = 'ctxmenu';
  const items = [
    ['▶ Putar sekarang', () => playSong({ ...song }, { force: true })],
    ['⏭ Putar berikutnya', () => { store.queue.splice(store.index + 1, 0, song); toast('Dijadwalkan berikutnya'); }],
    ['➕ Tambah ke antrian', () => { store.queue.push(song); toast('Ditambah ke antrian'); }],
    ['♡ Simpan ke playlist', () => saveCurrentToPlaylist(song)],
  ];
  items.push(['📻 Radio dari lagu ini', async () => {
    try {
      const next = await window.api.upnext(song.id);
      const list = [song, ...(next || [])].filter(Boolean).slice(0, 30);
      if (list.length) { playQueue(list); store.radio = true; toast(`Radio: ${song.title}`); }
    } catch { toast('Gagal memulai radio'); }
  }]);
  if (song.artist) items.push(['✦ Buka artis', () => window.runSearch(song.artist, 'artist')]);
  if (song.album) items.push(['💿 Buka album', () => window.runSearch(song.album, 'album')]);
  for (const [label, fn] of items) {
    const b = document.createElement('button');
    b.textContent = label;
    b.addEventListener('click', () => { closeCtx(); fn(); });
    m.appendChild(b);
  }
  document.body.appendChild(m);
  m.style.left = Math.min(e.clientX, innerWidth - m.offsetWidth - 8) + 'px';
  m.style.top = Math.min(e.clientY, innerHeight - m.offsetHeight - 8) + 'px';
  document.addEventListener('click', closeCtx, { once: true });
}
window.openCtx = openCtx;

// --- now-playing besar (klik artwork): progress + kontrol ---
function openNowPlaying() {
  const s = store.current;
  if (!s) return;
  if (window.__npClose) { window.__npClose(); }
  const ov = document.createElement('div');
  ov.className = 'npoverlay';
  ov.innerHTML = `<button class="npclose" aria-label="Tutup">✕</button>
    <img class="npimg" src="${esc(s.thumb || '')}" alt="" onerror="this.style.display='none'">
    <div class="nptitle">${esc(s.title)}</div>
    <div class="npartist">${esc(s.artist || '')}</div>
    <div class="npalbum">${esc(s.album || '')}</div>
    <div class="npprog"><span class="nptime" id="npCur">0:00</span><input type="range" id="npSeek" min="0" max="100" step="0.1" value="0"><span class="nptime" id="npDur">0:00</span></div>
    <div class="npbtns">
      <button id="npPrev" aria-label="Sebelumnya">⏮</button>
      <button id="npPlay" aria-label="Putar/hentikan">⏯</button>
      <button id="npNext" aria-label="Berikutnya">⏭</button>
    </div>
    <div class="npbtns npsec">
      <button id="npShuffle" aria-label="Acak">🔀</button>
      <button id="npRepeat" aria-label="Ulangi">🔁</button>
    </div>`;
  document.body.appendChild(ov);
  const audio = document.getElementById('audio');
  const seek = ov.querySelector('#npSeek'), cur = ov.querySelector('#npCur'), dur = ov.querySelector('#npDur'), playBtn = ov.querySelector('#npPlay');
  const sh = ov.querySelector('#npShuffle'), rep = ov.querySelector('#npRepeat');
  let npSeeking = false;
  const tick = () => {
    const d = audio.duration || 0, t = audio.currentTime || 0;
    cur.textContent = fmt(t); dur.textContent = fmt(d);
    if (d && !npSeeking) seek.value = (t / d) * 100;
    playBtn.classList.toggle('playing', !audio.paused);
    sh.classList.toggle('on', store.shuffle);
    rep.classList.toggle('on', store.repeat !== 'off');
  };
  tick();
  const iv = setInterval(tick, 500);
  const close = () => { clearInterval(iv); if (window.__npClose === close) window.__npClose = null; ov.remove(); };
  window.__npClose = close;
  ov.addEventListener('click', (e) => { if (e.target === ov) close(); });
  ov.querySelector('.npclose').addEventListener('click', close);
  ov.querySelector('#npPrev').addEventListener('click', prev);
  ov.querySelector('#npNext').addEventListener('click', next);
  ov.querySelector('#npPlay').addEventListener('click', toggle);
  sh.addEventListener('click', () => { toggleShuffle(); tick(); });
  rep.addEventListener('click', () => { cycleRepeat(); tick(); });
  seek.addEventListener('pointerdown', () => { npSeeking = true; });
  seek.addEventListener('input', () => {
    const d = audio.duration || 0;
    cur.textContent = fmt((seek.value / 100) * d);
  });
  seek.addEventListener('change', () => {
    const d = audio.duration || 0;
    if (d) audio.currentTime = (seek.value / 100) * d;
    npSeeking = false;
    tick();
  });
  seek.addEventListener('pointerup', () => { npSeeking = false; setTimeout(tick, 50); });
}
const pbArtEl = document.getElementById('pbArt');
if (pbArtEl) pbArtEl.addEventListener('click', openNowPlaying);

function renderQueue() {
  const body = document.getElementById('queueBody');
  const list = store.queue;
  if (!list.length) {
    body.innerHTML = `<div class="q-toolbar"><span class="q-count">0 lagu</span><button class="q-btn" id="qSave">＋ Simpan ke playlist</button></div><div class="lp-line">Antrian kosong.</div>`;
    const save = body.querySelector('#qSave');
    if (save) save.addEventListener('click', saveCurrentToPlaylist);
    return;
  }
  body.innerHTML = `<div class="q-toolbar"><span class="q-count">${list.length} lagu</span><button class="q-btn" id="qClear">Kosongkan</button><button class="q-btn" id="qSave">＋ Simpan</button></div>` +
    list.map((s, i) => `<div class="lp-line qrow ${i === store.index ? 'active' : ''}" data-i="${i}" draggable="true">
      ${s.thumb ? `<img class="qcov" src="${esc(s.thumb)}" alt="" loading="lazy">` : '<div class="qcov"></div>'}
      <div class="q-main"><b>${esc(s.title)}</b><br><span class="q-art">${esc(s.artist || '')}</span></div>
      <span class="q-act" data-act="up" title="Naik">▲</span>
      <span class="q-act" data-act="down" title="Turun">▼</span>
      <span class="q-act q-x" data-act="rm" title="Hapus">✕</span>
    </div>`).join('');
  body.querySelector('#qClear')?.addEventListener('click', () => { clearQueue(); renderQueue(); });
  body.querySelector('#qSave')?.addEventListener('click', () => {
    const name = prompt('Nama playlist baru:', 'Antrian');
    if (!name || !name.trim()) return;
    let pls = [];
    try { pls = JSON.parse(localStorage.getItem('playlists') || '[]'); } catch {}
    pls.unshift({ id: 'p' + Date.now(), name: name.trim(), songs: store.queue.slice(), created: true, matched: 0, total: store.queue.length, at: Date.now() });
    localStorage.setItem('playlists', JSON.stringify(pls.slice(0, 40)));
    toast(`Antrian disimpan sebagai "${name.trim()}"`);
  });
}

// Satu handler delegated untuk panel antrian — diregistrasi sekali di init agar
// tidak menumpuk (renderQueue dipanggil ulang saat timeupdate).
function onQueueClick(e) {
  const body = document.getElementById('queueBody');
  if (!body.contains(e.target)) return;
  const act = e.target.closest('[data-act]');
  if (act) {
    const row = act.closest('.qrow');
    if (!row) return;
    const i = Number(row.dataset.i);
    e.stopPropagation();
    if (act.dataset.act === 'up') { moveQueue(i, i - 1); renderQueue(); }
    else if (act.dataset.act === 'down') { moveQueue(i, i + 1); renderQueue(); }
    else if (act.dataset.act === 'rm') { removeFromQueue(i); renderQueue(); }
    return;
  }
  const row = e.target.closest('.qrow');
  if (row) {
    const i = Number(row.dataset.i);
    if (i >= 0 && store.queue[i]) { playAt(store.queue, i); setTimeout(renderQueue, 400); }
  }
}

// --- drag & drop reorder (parity Spotify) ---
let dragFrom = -1;
const qBody = document.getElementById('queueBody');
qBody.addEventListener('dragstart', (e) => {
  const row = e.target.closest('.qrow');
  if (!row) return;
  dragFrom = Number(row.dataset.i);
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', String(dragFrom));
  row.classList.add('dragging');
});
qBody.addEventListener('dragover', (e) => {
  const row = e.target.closest('.qrow');
  if (!row || dragFrom < 0) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
});
qBody.addEventListener('drop', (e) => {
  const row = e.target.closest('.qrow');
  if (!row || dragFrom < 0) return;
  e.preventDefault();
  const to = Number(row.dataset.i);
  if (to !== dragFrom) {
    const [it] = store.queue.splice(dragFrom, 1);
    store.queue.splice(to, 0, it);
    if (store.index === dragFrom) store.index = to;
    else if (dragFrom < store.index && to >= store.index) store.index--;
    else if (dragFrom > store.index && to <= store.index) store.index++;
  }
  dragFrom = -1;
  renderQueue();
});
qBody.addEventListener('dragend', () => { dragFrom = -1; renderQueue(); });

let lastQueueSig = '';

function init() {
  try { bindUI(); } catch (e) { console.error('bindUI failed', e); }
  // Pin ke tampilan Spotify setiap boot (menimpa state lama dari sesi sebelumnya)
  applyTheme('spotify');
  applyGlass(true);
  document.querySelector('#glassToggle').addEventListener('click', () => {
    applyGlass(document.documentElement.dataset.glass === 'off');
  });

  document.querySelectorAll('.nav-item[data-route]').forEach((b) =>
    b.addEventListener('click', () => go(b.dataset.route))
  );
  document.querySelectorAll('#themeRow button').forEach((b) =>
    b.addEventListener('click', () => applyTheme(b.dataset.themeI))
  );
  const lyricsBtn = document.querySelector('[data-action="toggleLyrics"]');
  lyricsBtn.addEventListener('click', () => {
    panel.classList.toggle('open');
    lyricsBtn.classList.toggle('active', panel.classList.contains('open'));
    document.getElementById('queuePanel').classList.remove('open');
    document.querySelector('#queueBtn').classList.remove('active');
    if (panel.classList.contains('open')) loadLyrics();
  });

  // queue ("Up next") panel
  const queueBtn = document.querySelector('#queueBtn');
  queueBtn.addEventListener('click', () => {
    const qp = document.getElementById('queuePanel');
    const open = qp.classList.toggle('open');
    queueBtn.classList.toggle('active', open);
    if (open) {
      panel.classList.remove('open');
      lyricsBtn.classList.remove('active');
      renderQueue();
    }
  });
  document.getElementById('queueBody').addEventListener('click', onQueueClick);
  document.getElementById('audio').addEventListener('timeupdate', () => {
    if (document.getElementById('queuePanel').classList.contains('open')) {
      // Re-render hanya saat antrian/current berubah, bukan tiap timeupdate
      // (~4x/dt) — mencegah reset scroll dan klik terjeda jatuh.
      const sig = (store.current?.id ?? '') + '|' + store.queue.length;
      if (sig !== lastQueueSig) { lastQueueSig = sig; renderQueue(); }
    }
  });

  try { if (getComputedStyle(canvas).display !== 'none') { remakeBlobs(); requestAnimationFrame(frame); } } catch (e) { console.error('ambient failed', e); }
  if (!localStorage.getItem('hintShown')) {
    localStorage.setItem('hintShown', '1');
    setTimeout(() => toast('Kunci: Spasi putar/berhenti · N/P berikutnya/sebelumnya · S acak · R ulangi · L sukai · H Koleksi · C cari'), 1600);
  }
  go('home');
  document.querySelector('#view').addEventListener('scroll', () => {}, { passive: true });
  window.addEventListener('error', (e) => {
    const v = document.getElementById('view');
    if (v && v.querySelector('.boot')?.textContent?.includes('Memuat')) {
      v.innerHTML = `<div class="boot">Error: ${esc(String(e.message || e).slice(0, 120))}</div>`;
    }
  });
}
init();
