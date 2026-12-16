// player.js — hardened audio engine + queue + player-bar UI.

// Pulihkan queue + index dari sesi sebelumnya (resume ala "lanjutkan").
function loadSavedQueue() {
  try {
    const raw = JSON.parse(localStorage.getItem('queue') || 'null');
    if (raw && Array.isArray(raw.queue)) {
      const q = raw.queue.filter((s) => s && s.id);
      if (q.length) return { queue: q, index: Math.min(Number(raw.index) || 0, q.length - 1) };
    }
  } catch {}
  return null;
}
const savedQ = loadSavedQueue();

export const store = {
  queue: savedQ ? savedQ.queue : [],
  index: savedQ ? savedQ.index : -1,
  current: null,
  wasRestored: !!savedQ,
  liked: new Set(JSON.parse(localStorage.getItem('liked') || '[]')),
  history: JSON.parse(localStorage.getItem('history') || '[]'),
  shuffle: localStorage.getItem('shuffle') === '1',
  smartShuffle: localStorage.getItem('smartShuffle') === '1',
  repeat: localStorage.getItem('repeat') || 'off',  // off | all | one
  radio: false,           // radio mode: auto-refill via upnext
  seeking: false,
  muted: false,
  lastVol: Number(localStorage.getItem('vol') || 80),
  rate: Number(localStorage.getItem('rate') || 1),
  sleepMin: 0,            // active sleep timer minutes (0 = off)
  xfade: Number(localStorage.getItem('xfade') || 0),
  autoplay: localStorage.getItem('autoplay') !== '0',
  dj: false,               // AI DJ / kurasi berkelanjutan
  eq: { bass: 0, mid: 0, treble: 0, enabled: false }, // 3-band EQ: bass/mid/treble (+/- 24 dB)
  loading: false,
};

export function persistLiked() { localStorage.setItem('liked', JSON.stringify([...store.liked])); }
export function persistQueue() {
  try { localStorage.setItem('queue', JSON.stringify({ queue: store.queue.slice(0, 200), index: store.index })); } catch {}
}
export function persistEQ() {
  try { localStorage.setItem('eq', JSON.stringify(store.eq)); } catch {}
}
export function loadEQ() {
  try { const raw = localStorage.getItem('eq'); if (raw) store.eq = { ...store.eq, ...JSON.parse(raw) }; } catch {}
}
export function pushHistory(s) {
  if (!s) return;
  store.history.unshift(s);
  store.history = store.history.slice(0, 120);
  localStorage.setItem('history', JSON.stringify(store.history));
}

// --- volume ramps / crossfade (fade in/out) ---
let volRamp = null;
let isAdvancing = false;
function stopVolRamp() { if (volRamp) { clearInterval(volRamp.timer); volRamp = null; } }
function targetVol() { return store.muted ? 0 : store.lastVol / 100; }
function setVol(v) { audio.volume = Math.max(0, Math.min(1, v)); }
function rampTo(v, ms, done) {
  stopVolRamp();
  const from = audio.volume, t0 = Date.now();
  if (ms <= 0 || v === from) { setVol(v); done && done(); return; }
  volRamp = { timer: setInterval(() => {
    const p = Math.min(1, (Date.now() - t0) / ms);
    setVol(from + (v - from) * p);
    if (p >= 1) { stopVolRamp(); done && done(); }
  }, 30) };
}
function fadeIn() { if (store.xfade > 0 && !store.muted) { setVol(0); rampTo(targetVol(), Math.min(store.xfade * 1000, 1500)); } else setVol(targetVol()); }
function fadeOut(done) { if (store.xfade > 0 && audio.volume > 0.01) rampTo(0, Math.min(store.xfade * 1000, 2000), done); else done && done(); }
function updateXfadeUI() { const b = document.getElementById('xfadeBtn'); if (b) { b.textContent = 'XF ' + store.xfade + 's'; b.classList.toggle('on', store.xfade > 0); } }
export function cycleXfade() {
  const order = [0, 3, 5];
  store.xfade = order[(order.indexOf(store.xfade) + 1) % order.length] || 0;
  localStorage.setItem('xfade', String(store.xfade));
  updateXfadeUI();
}

// --- OS media controls / now-playing metadata (parity Spotify) ---
function updateMediaSession() {
  if (!('mediaSession' in navigator)) return;
  const s = store.current;
  navigator.mediaSession.metadata = new MediaMetadata({
    title: s ? s.title || '' : '',
    artist: s ? s.artist || '' : '',
    album: s ? s.album || '' : '',
    artwork: s && s.thumb ? [{ src: s.thumb, sizes: '512x512' }] : [],
  });
  navigator.mediaSession.playbackState = audio.paused ? 'paused' : 'playing';
}
function setupMediaSession() {
  if (!('mediaSession' in navigator)) return;
  const ms = navigator.mediaSession;
  const guard = (fn) => () => { if (store.current) fn(); };
  ms.setActionHandler('play', guard(() => audio.play().catch(() => {})));
  ms.setActionHandler('pause', guard(() => audio.pause()));
  ms.setActionHandler('previoustrack', guard(prev));
  ms.setActionHandler('nexttrack', guard(next));
  ms.setActionHandler('seekto', (d) => { if (d.seekTime != null) audio.currentTime = d.seekTime; });
  ms.setActionHandler('seekbackward', () => { audio.currentTime = Math.max(0, audio.currentTime - 10); });
  ms.setActionHandler('seekforward', () => { audio.currentTime = Math.min(audio.duration || Infinity, audio.currentTime + 10); });
}

// --- autoplay toggle ---
function updateAutoplayUI() {
  const b = document.getElementById('autoBtn');
  if (b) b.classList.toggle('on', store.autoplay);
}
export function cycleAutoplay() {
  store.autoplay = !store.autoplay;
  localStorage.setItem('autoplay', store.autoplay ? '1' : '0');
  updateAutoplayUI();
}

// --- AI DJ / mode kurasi berkelanjutan ---
function updateDjUI() {
  const b = document.getElementById('djBtn');
  if (b) b.classList.toggle('on', store.dj);
}
export function toggleDj() {
  store.dj = !store.dj;
  updateDjUI();
  if (store.dj) {
    store.autoplay = true; updateAutoplayUI();
    store.smartShuffle = true; updateSmartShuffleUI();
    localStorage.setItem('smartShuffle', '1');
    if (store.current) toast('AI DJ: mengkurasi dari "' + store.current.title + '"');
  }
}

// --- Smart Shuffle: sisipkan rekomendasi selaras di tengah acak ---
function updateSmartShuffleUI() {
  const b = document.getElementById('ssBtn');
  if (b) b.classList.toggle('on', store.smartShuffle);
}
export function cycleSmartShuffle() {
  store.smartShuffle = !store.smartShuffle;
  localStorage.setItem('smartShuffle', store.smartShuffle ? '1' : '0');
  updateSmartShuffleUI();
}

const audio = document.getElementById('audio');
const playBtn = document.getElementById('playBtn');
const seekEl = document.getElementById('seek');
const curEl = document.getElementById('curTime');
const durEl = document.getElementById('durTime');
const volEl = document.getElementById('vol');

export function fmt(sec) {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}
function pause() { playBtn.classList.toggle('playing', !audio.paused); }
function updateArt() {
  const s = store.current;
  document.getElementById('pbTitle').textContent = s ? s.title : 'Belum ada lagu';
  document.getElementById('pbArtist').textContent = s ? (s.artist || '') : '';
  document.getElementById('pbArt').style.backgroundImage = s && s.thumb ? `url("${s.thumb}")` : '';
  document.getElementById('likeBtn').classList.toggle('on', !!(s && store.liked.has(s.id)));
  document.getElementById('repeatBtn').classList.toggle('on', store.repeat !== 'off');
  document.getElementById('shuffleBtn').classList.toggle('on', store.shuffle);
  updateMediaSession();
}
function updateSleepUI() {
  const b = document.getElementById('sleepBtn');
  if (!b) return;
  const on = store.sleepMin > 0;
  b.classList.toggle('on', on);
  b.textContent = on ? String(store.sleepMin) : '🌙';
  b.title = on ? `Sleep timer: ${store.sleepMin} menit (klik utk ubah)` : 'Sleep timer (off)';
}
function updateRateUI() {
  const b = document.getElementById('rateBtn');
  if (!b) return;
  b.textContent = store.rate + '×';
  b.title = 'Kecepatan putar: ' + store.rate + '×';
}
function setLoading(on) {
  store.loading = on;
  playBtn.classList.toggle('loading', on);
  playBtn.disabled = on;
}

export async function loadStream(song, opts = {}) {
  // URL lokal (unduhan/berkas/relay) bisa diputar penuh offline.
  if (song.url && (song.url.startsWith('spotdl://') || song.url.startsWith('http://127.0.0.1:') || song.url.startsWith('file://'))) return song.url;
  // Offline & tak ada sumber lokal → gagal cepat, bukan coba jaringan.
  if (navigator.onLine === false) throw new Error('Offline: lagu ini belum diunduh');
  const r = await window.api.stream(song.id, opts);
  if (!r || !r.ok) throw new Error((r && r.error) || 'stream tidak tersedia');
  return r.url;
}

export async function playSong(song, opts = {}) {
  if (!song) return;
  const same = store.current && store.current.id === song.id;
  if (same && audio.src && !audio.paused && !opts.force) return; // already playing
  if (same && opts.togglePause) { toggle(); return; }
  // Automix: transisi mulus saat pindah ke lagu lain (fade-out dulu bila xfade on)
  if (!same && store.current && audio.src && store.xfade > 0) {
    await new Promise((res) => fadeOut(res));
  }
  store.current = song;
  song.__retries = 0; // hitung ulang percobaan pemulihan per putar
  updateArt();
  pushHistory(song);
  if (same && audio.src && opts.force) audio.currentTime = 0;
  setLoading(true);
  try {
    const id = song.id;
    const url = await loadStream(song);
    if (store.current?.id !== id) return; // pengguna pindah lagu — jangan timpa src
    song.streamUrl = url;
    if (audio.src !== url) audio.src = url;
    await audio.play().catch(() => {});
    fadeIn();
  } catch (e) {
    const msg = String(e?.message || e);
    // Hide the raw IPC/TypeError noise; show something actionable.
    const clean = msg.includes('fetch failed') || msg.includes('remote method')
      ? 'Gagal menghubungi YouTube Music. Coba lagi.'
      : msg.slice(0, 100);
    toast('Gagal memuat lagu: ' + clean);
  } finally {
    setLoading(false);
    pause();
    updateTime();
  }
}

function playItem(i) { const s = store.queue[i]; if (s) playSong(s); }

export function playQueue(list, start = 0) {
  if (!list || !list.length) return;
  store.queue = list.slice();
  store.index = start;
  persistQueue();
  playItem(start);
}
export function playAt(list, i) {
  store.queue = list.slice();
  store.index = i;
  persistQueue();
  playItem(i);
}

// --- queue management ---
export function moveQueue(from, to) {
  if (from < 0 || from >= store.queue.length || to < 0 || to >= store.queue.length || from === to) return;
  const [it] = store.queue.splice(from, 1);
  store.queue.splice(to, 0, it);
  if (store.index === from) store.index = to;
  else if (from < store.index && to >= store.index) store.index--;
  else if (from > store.index && to <= store.index) store.index++;
  persistQueue();
}
export function removeFromQueue(i) {
  if (i < 0 || i >= store.queue.length) return;
  const wasCurrent = i === store.index;
  store.queue.splice(i, 1);
  if (wasCurrent) {
    stopPlayback();
    if (store.queue.length) {
      store.index = Math.min(i, store.queue.length - 1);
      playItem(store.index);
    } else {
      store.index = -1;
      store.current = null;
      audio.removeAttribute('src'); audio.load();
      updateArt();
    }
  } else if (i < store.index) {
    store.index--;
  }
}
export function clearQueue() {
  store.queue = [];
  store.index = -1;
  store.current = null;
  store.radio = false;
  stopPlayback();
  audio.removeAttribute('src'); audio.load();
  updateArt();
}
export function startRadio(list) {
  if (!list || !list.length) return;
  store.queue = list.slice();
  store.index = 0;
  store.radio = true;
  playItem(0);
}

// --- sleep timer & playback speed ---
let sleepHandle = null;
export function setSleepTimer(minutes) {
  clearSleepTimer();
  if (!minutes || minutes <= 0) return;
  store.sleepMin = minutes;
  sleepHandle = setTimeout(() => {
    stopPlayback();
    toast(`Sleep timer: pemutaran berhenti (${minutes} mnt)`);
    store.sleepMin = 0;
    updateSleepUI();
  }, minutes * 60000);
  updateSleepUI();
}
export function clearSleepTimer() {
  clearTimeout(sleepHandle);
  sleepHandle = null;
  store.sleepMin = 0;
  updateSleepUI();
}
export function cycleRate() {
  const rates = [1, 1.25, 1.5, 2];
  const next = rates[(rates.indexOf(store.rate) + 1) % rates.length] || 1;
  store.rate = next;
  audio.playbackRate = next;
  localStorage.setItem('rate', String(next));
  updateRateUI();
}

async function ensureUpNext() {
  const cur = store.current;
  if (!cur) return false;
  const seen = new Set(store.queue.map((s) => s.id));
  try {
    const nextList = await window.api.upnext(cur.id);
    const fresh = nextList.filter((s) => !seen.has(s.id));
    if (fresh.length) { store.queue.push(...fresh); return true; }
  } catch {}
  return false;
}

function stopPlayback() { audio.pause(); pause(); stopVolRamp(); setVol(targetVol()); }

// Pulihkan pemutaran yang gagal: resolve segar & lanjut dari posisi terputus,
// hingga MAX_RETRIES, baru lewati lagu. Sinkron (tanpa setTimeout) → tak ada
// jendela lompat ganda jika pengguna klik next bersamaan.
const MAX_RETRIES = 2;
async function recoverTrack(s) {
  const pos = audio.currentTime || 0;
  s.__retries = (s.__retries || 0) + 1;
  if (s.__retries > MAX_RETRIES) {
    toast('Gagal memutar, lanjut lagu berikutnya…');
    next(); return;
  }
  toast(`Gagal memutar, mencoba lagi… (${s.__retries}/${MAX_RETRIES})`);
  try {
    const url = await loadStream(s, { force: true });
    if (store.current !== s) return;
    if (audio.src !== url) audio.src = url;
    audio.load();
    const resume = () => {
      try { if (pos > 0 && audio.duration && pos < audio.duration - 1) audio.currentTime = pos; } catch {}
    };
    audio.addEventListener('loadedmetadata', resume, { once: true });
    audio.play().catch(() => {});
  } catch {
    if (store.current !== s) return;
    recoverTrack(s);
  }
}

// Watchdog anti-stall: jika <audio> berhenti diam-diam (tanpa 'error'/'ended',
// mis. buffer macet) saat sedang putar, pulihkan agar lagu tuntas ke durasi penuh.
let lastProg = 0;
let stallTicks = 0;
function maybeRecoverStall() {
  const c = store.current;
  if (!c || audio.paused || audio.loop || store.seeking) { stallTicks = 0; return; }
  const t = audio.currentTime || 0;
  if (t === lastProg && t > 0 && audio.readyState >= 3) {
    if (++stallTicks >= 12) {
      stallTicks = 0;
      toast('Pemutaran tertahan, memulihkan…');
      recoverTrack(c);
    }
  } else stallTicks = 0;
  lastProg = t;
}

async function advance() {
  // Guard re-entry: 'ended' + klik next bersamaan dulu memicu dua advance
  // paralel (double-await fadeOut) → lagu lompat ganda.
  if (isAdvancing) return;
  isAdvancing = true;
  try {
    let list = store.queue;
    let i = store.index + 1;
    if ((store.dj || (store.smartShuffle && store.shuffle)) && store.current) {
      // AI DJ / Smart Shuffle: sisipkan 1 rekomendasi selaras (up-next)
      try {
        const seen = new Set(list.map((s) => s.id));
        const nextList = await window.api.upnext(store.current.id);
        const fresh = nextList.filter((s) => s && s.id && !seen.has(s.id));
        if (fresh.length) {
          const pick = fresh[Math.floor(Math.random() * Math.min(fresh.length, 3))];
          list.splice(store.index + 1, 0, pick);
          i = store.index + 1;
          persistQueue();
        } else if (list.length > 1) { do { i = Math.floor(Math.random() * list.length); } while (i === store.index); }
      } catch { if (list.length > 1) { do { i = Math.floor(Math.random() * list.length); } while (i === store.index); } }
    } else if (store.shuffle && list.length > 1) { do { i = Math.floor(Math.random() * list.length); } while (i === store.index); }
    if (i >= list.length) {
      if (store.repeat === 'all' && list.length) { i = 0; }
      else if (list.length) {
        const added = store.autoplay ? await ensureUpNext() : false;
        if (added) { i = store.index + 1; if (i >= store.queue.length) return; }
        else { stopPlayback(); toast('Akhir antrian'); return; }
      } else { stopPlayback(); return; }
    }
    if (i !== store.index) await new Promise((res) => fadeOut(res));
    store.index = i;
    persistQueue();
    playItem(i);
  } finally { isAdvancing = false; }
}

export function next() { advance(); }
export function prev() {
  if (!store.queue.length) return;
  if (audio.currentTime > 3) { audio.currentTime = 0; return; }
  store.index = Math.max(0, store.index - 1);
  playItem(store.index);
}
export function toggle() {
  if (!store.current) { toast('Pilih lagu dulu'); return; }
  if (audio.paused) audio.play().catch(() => {}); else audio.pause();
}
export function toggleShuffle() { store.shuffle = !store.shuffle; updateArt(); }
export function cycleRepeat() {
  store.repeat = store.repeat === 'off' ? 'all' : store.repeat === 'all' ? 'one' : 'off';
  audio.loop = store.repeat === 'one';
  updateArt();
}
export function toggleLike() {
  const s = store.current;
  if (!s) return;
  if (store.liked.has(s.id)) store.liked.delete(s.id); else store.liked.add(s.id);
  persistLiked(); updateArt();
}
export function toggleMute() {
  store.muted = !store.muted;
  audio.muted = store.muted;
  document.getElementById('volIcon').classList.toggle('on', store.muted);
  if (!store.muted && audio.volume === 0) { audio.volume = store.lastVol / 100; volEl.value = store.lastVol; }
}

function updateTime() {
  const d = audio.duration || 0;
  if (!store.seeking) {
    const p = d ? (audio.currentTime / d) * 100 : 0;
    seekEl.value = p;
    curEl.textContent = fmt(audio.currentTime);
    seekEl.style.background = `linear-gradient(90deg, var(--accent) ${p}%, #4d4d4d ${p}%)`;
  }
  durEl.textContent = fmt(d);
}

export function bindUI() {
  audio.addEventListener('timeupdate', updateTime);
  audio.addEventListener('ended', () => advance());
  audio.addEventListener('error', () => {
    if (!store.current) return;
    recoverTrack(store.current);
  });
  audio.addEventListener('play', () => updateMediaSession());
  audio.addEventListener('pause', () => updateMediaSession());

  audio.playbackRate = store.rate || 1;
  audio.loop = store.repeat === 'one';
  setInterval(maybeRecoverStall, 1000);
  setupMediaSession();

  playBtn.addEventListener('click', toggle);
  const rateBtn = document.getElementById('rateBtn');
  if (rateBtn) rateBtn.addEventListener('click', cycleRate);
  const sleepBtn = document.getElementById('sleepBtn');
  if (sleepBtn) sleepBtn.addEventListener('click', () => {
    const order = [0, 15, 30, 60];
    const next = order[(order.indexOf(store.sleepMin) + 1) % order.length];
    next ? setSleepTimer(next) : clearSleepTimer();
  });
  const xfb = document.getElementById('xfadeBtn');
  if (xfb) xfb.addEventListener('click', cycleXfade);
  updateXfadeUI();
  const autoBtn = document.getElementById('autoBtn');
  if (autoBtn) autoBtn.addEventListener('click', cycleAutoplay);
  updateAutoplayUI();
  const ssBtn = document.getElementById('ssBtn');
  if (ssBtn) ssBtn.addEventListener('click', cycleSmartShuffle);
  updateSmartShuffleUI();
  const djBtn = document.getElementById('djBtn');
  if (djBtn) djBtn.addEventListener('click', toggleDj);
  updateDjUI();
  document.getElementById('nextBtn').addEventListener('click', next);
  document.getElementById('prevBtn').addEventListener('click', prev);
  document.getElementById('shuffleBtn').addEventListener('click', toggleShuffle);
  document.getElementById('repeatBtn').addEventListener('click', cycleRepeat);
  document.getElementById('likeBtn').addEventListener('click', toggleLike);
  document.getElementById('volIcon').addEventListener('click', toggleMute);
  document.getElementById('dlBtn').addEventListener('click', async () => {
    const s = store.current;
    if (!s) { toast('Putar lagu dulu'); return; }
    toast('Mengunduh…');
    const r = await window.api.download({ id: s.id, title: s.title, artist: s.artist, album: s.album, duration: s.duration, thumb: s.thumb });
    toast(r.ok ? `Tersimpan: ${r.entry.title}` : 'Unduh gagal: ' + String(r.error || '').slice(0, 60));
    window.dispatchEvent(new CustomEvent('downloads-changed'));
  });

  // seek — smooth scrub, commit only on release
  seekEl.addEventListener('pointerdown', () => { store.seeking = true; });
  seekEl.addEventListener('input', () => {
    const d = audio.duration || 0;
    curEl.textContent = fmt((seekEl.value / 100) * d);
  });
  seekEl.addEventListener('change', () => {
    const d = audio.duration || 0;
    audio.currentTime = (seekEl.value / 100) * d;
    store.seeking = false;
    updateTime();
  });
  seekEl.addEventListener('pointerup', () => { store.seeking = false; });

  // volume
  volEl.value = store.lastVol;
  audio.volume = store.lastVol / 100;
  const volFill = () => { volEl.style.background = `linear-gradient(90deg, var(--accent) ${store.lastVol}%, #4d4d4d ${store.lastVol}%)`; };
  volFill();
  volEl.addEventListener('input', () => {
    store.lastVol = Number(volEl.value);
    audio.volume = store.lastVol / 100;
    audio.muted = store.lastVol === 0 ? true : false;
    store.muted = audio.muted;
    document.getElementById('volIcon').classList.toggle('on', store.muted);
    localStorage.setItem('vol', String(store.lastVol));
    volFill();
  });

  // keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    if (e.code === 'Space') { e.preventDefault(); toggle(); }
    else if (e.code === 'ArrowRight') { audio.currentTime = Math.min((audio.duration || 0), audio.currentTime + 5); }
    else if (e.code === 'ArrowLeft') { audio.currentTime = Math.max(0, audio.currentTime - 5); }
    else if (e.key === 'n' || e.key === 'N') next();
    else if (e.key === 'p' || e.key === 'P') prev();
    else if (e.key === 's' || e.key === 'S') toggleShuffle();
    else if (e.key === 'r' || e.key === 'R') cycleRepeat();
    else if (e.key === 'l' || e.key === 'L') toggleLike();
    else if (e.key === 'm' || e.key === 'M') { toggleMute(); }
    // Catatan: ↑/↓ sengaja TIDAK di-intercept — biarkan scroll vertikal normal.
  });

  updateArt();
  updateSleepUI();
  updateRateUI();
  pause();
  updateTime();
}

// toast helper
window.toast = function (msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(window.__t);
  window.__t = setTimeout(() => t.classList.remove('show'), 2600);
};
