// app.js — boot, routing, themes, ambient background, lyrics panel.
import { store, bindUI, fmt, playAt } from './player.js';
import { renderHome, renderSearch, renderLibrary, renderDownloads } from './views.js';

const view = document.getElementById('view');
const ROUTES = { home: renderHome, search: renderSearch, library: renderLibrary, downloads: renderDownloads };
let currentRoute = null;

function setActive(route) {
  currentRoute = route;
  document.querySelectorAll('.nav-item[data-route]').forEach((b) => b.classList.toggle('active', b.dataset.route === route));
}

const TITLES = { home: 'Beranda', search: 'Cari', library: 'Koleksi', downloads: 'Unduhan' };
function go(route) {
  setActive(route);
  document.getElementById('tbTitle').textContent = TITLES[route] || 'Spotifree';
  (ROUTES[route] || renderHome)();
}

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
    lyricsBody.innerHTML = l.lines.map((ln, i) => `<div class="lp-line" data-i="${i}" data-t="${ln.t ?? ''}">${ln.text || '&nbsp;'}</div>`).join('');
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

function renderQueue() {
  const body = document.getElementById('queueBody');
  const list = store.queue;
  if (!list.length) { body.innerHTML = '<div class="lp-line">Antrian kosong.</div>'; return; }
  body.innerHTML = list.map((s, i) =>
    `<div class="lp-line qrow ${i === store.index ? 'active' : ''}" data-i="${i}"><b>${s.title}</b><br><span style="color:var(--muted);font-size:12px">${s.artist || ''}</span></div>`
  ).join('');
  body.querySelectorAll('.qrow').forEach((el) => el.addEventListener('click', () => {
    const i = Number(el.dataset.i);
    if (i >= 0 && store.queue[i]) { playAt(store.queue, i); setTimeout(renderQueue, 400); }
  }));
}

function init() {
  try { bindUI(); } catch (e) { console.error('bindUI failed', e); }
  applyTheme(localStorage.getItem('theme') || 'spotify');
  applyGlass(localStorage.getItem('glass') !== '0');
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
  document.getElementById('audio').addEventListener('timeupdate', () => {
    if (document.getElementById('queuePanel').classList.contains('open')) renderQueue();
  });

  try { remakeBlobs(); requestAnimationFrame(frame); } catch (e) { console.error('ambient failed', e); }
  go('home');
  document.querySelector('#view').addEventListener('scroll', () => {}, { passive: true });
  window.addEventListener('error', (e) => {
    const v = document.getElementById('view');
    if (v && v.querySelector('.boot')?.textContent?.includes('Memuat')) {
      v.innerHTML = `<div class="boot">Error: ${String(e.message || e).slice(0, 120)}</div>`;
    }
  });
}
init();
