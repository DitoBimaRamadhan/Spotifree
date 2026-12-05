// ============================================================
// Spotifree - mesin audio
// - Player: antrean, shuffle/repeat, kontrol waktu dan volume
// - Generator: musik sintetis WebAudio (deterministik per seed lagu)
//   dipakai untuk lagu katalog yang tidak punya file audio.
// ============================================================

// ---------- generator musik ----------
class MusicGenerator {
  constructor(ctx, master) {
    this.ctx = ctx;
    this.master = master;
    this.noise = null;
    this.stepDur = 0;
    this.chords = []; // [{root, tones[]}]
    this.idx = 0;
    this.timer = 0;
    this.anchor = 0;   // ctx.currentTime saat mulai
    this.offset = 0;   // offset seek (dtk)
    this.total = 0;    // durasi lagu
    this.steps = 64;   // 16 step x 4 bar
    this.playing = false;
    this.onEnd = null; // dipanggil saat lagu mencapai durasi penuh
    this._endTimer = 0; // timer akhir lagu (onEnd tepat pada durasi penuh)
    this._makeNoise();
  }

  _makeNoise() {
    const len = this.ctx.sampleRate * 0.5;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noise = buf;
  }

  // scale: interval semiton dari root
  _freq(rootMidi, semis) { return 440 * Math.pow(2, (rootMidi + semis - 69) / 12); }

  _build(seed, total) {
    const r = (() => { let a = seed >>> 0; return () => { a += 0x6D2B79F5; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; })();
    const rootMidi = 48 + Math.floor(r() * 12);          // C2..B2
    const bpm = 72 + Math.floor(r() * 48);              // 72-119
    this.stepDur = 60 / bpm / 4;
    this.total = Number(total) > 0 ? total : 120;
    const scale = [0, 2, 4, 5, 7, 9, 11];               // mayor
    const prog = [0, 5, 3, 4];                           // I IV vi V
    this.chords = prog.map(d => {
      const tones = [0, 2, 4].map(i => this._freq(rootMidi, scale[(d + i) % 7] + 12));
      return { root: this._freq(rootMidi, scale[d] - 12), tones };
    });
    this.steps = 64;
    this.idx = 0;
  }

  start(seed, total, seekSec = 0) {
    this.stop();
    this._build(seed, total);
    this.anchor = this.ctx.currentTime;
    this.offset = seekSec;
    // tanpa modulo: idx relatif thd seek, biar scheduler mulai dari waktu yg benar
    this.idx = Math.max(0, Math.floor(seekSec / this.stepDur));
    this.playing = true;
    // timer lookahead 25ms
    this.timer = setInterval(() => this._tick(), 25);
    // onEnd tepat pada durasi penuh; ekor suara dibiarkan selesai sebelum stop.
    const remainMs = Math.max(0, (this.total - seekSec)) * 1000;
    this._endTimer = setTimeout(() => { if (this.playing) { this.stop(); if (this.onEnd) this.onEnd(); } }, remainMs);
  }

  _tick() {
    if (!this.playing) return;
    const ahead = 0.12;
    let scheduled = 0;
    while (scheduled < ahead) {
      const stepTime = this.anchor + this.idx * this.stepDur - this.offset;
      if (stepTime > this.ctx.currentTime + ahead) break;
      if (this.idx * this.stepDur > this.total) {
        // berhenti menjadwalkan (ekor tetap berbunyi); onEnd ditangani timer akhir.
        this.playing = false;
        if (this.timer) { clearInterval(this.timer); this.timer = 0; }
        return;
      }
      this._playStep(this.idx, stepTime);
      this.idx++;
      scheduled += this.stepDur;
    }
  }

  _playStep(idx, t) {
    const ctx = this.ctx;
    const bar = Math.floor(idx / 16) % 4;
    const s16 = idx % 16;
    const chord = this.chords[bar];
    const t0 = Math.max(t, ctx.currentTime + 0.01);

    // bass tiap ketukan (s16 % 4 == 0)
    if (s16 % 4 === 0) {
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.type = "triangle"; o.frequency.value = chord.root;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.22, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + this.stepDur * 3.6);
      o.connect(g); g.connect(this.master);
      o.start(t0); o.stop(t0 + this.stepDur * 3.8);
    }

    // pad tiap 2 ketukan
    if (s16 % 8 === 0) {
      chord.tones.forEach((f, i) => {
        const o = ctx.createOscillator(); const g = ctx.createGain();
        o.type = "sine"; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(0.06, t0 + 0.5);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + this.stepDur * 7.5);
        o.connect(g); g.connect(this.master);
        o.start(t0); o.stop(t0 + this.stepDur * 8);
      });
    }

    // arpeggio pluck tiap 16th (bervariasi)
    const arp = (this.idx % 2 === 0) ? [0, 2, 1, 2] : [1, 0, 2, 1];
    const f = chord.tones[arp[s16 % 4]] * 2;
    if (s16 % 2 === 0) {
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.type = "sawtooth"; o.frequency.value = f;
      const flt = ctx.createBiquadFilter(); flt.type = "lowpass"; flt.frequency.value = 1600;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.05, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + this.stepDur * 1.6);
      o.connect(flt); flt.connect(g); g.connect(this.master);
      o.start(t0); o.stop(t0 + this.stepDur * 1.8);
    }

    // hi-hat tiap 16th
    if (s16 % 2 === 0) {
      const s = ctx.createBufferSource(); s.buffer = this.noise;
      const hp = ctx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 7000;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.04, t0);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.05);
      s.connect(hp); hp.connect(g); g.connect(this.master);
      s.start(t0); s.stop(t0 + 0.08);
    }

    // kick tiap bar
    if (s16 === 0) {
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.type = "sine"; o.frequency.setValueAtTime(120, t0);
      o.frequency.exponentialRampToValueAtTime(40, t0 + 0.1);
      g.gain.setValueAtTime(0.5, t0);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.2);
      o.connect(g); g.connect(this.master);
      o.start(t0); o.stop(t0 + 0.25);
    }
  }

  getElapsed() { return this.offset + (this.ctx.currentTime - this.anchor); }

  seek(sec) {
    this.offset = Math.min(Math.max(0, sec), this.total);
    this.idx = Math.floor(this.offset / this.stepDur);
    this.anchor = this.ctx.currentTime;
    // jadwal ulang akhir lagu mengikuti offset baru.
    if (this._endTimer) { clearTimeout(this._endTimer); this._endTimer = 0; }
    const remainMs = Math.max(0, (this.total - this.offset)) * 1000;
    this._endTimer = setTimeout(() => { if (this.playing) { this.stop(); if (this.onEnd) this.onEnd(); } }, remainMs);
  }

  stop() {
    this.playing = false;
    if (this.timer) { clearInterval(this.timer); this.timer = 0; }
    if (this._endTimer) { clearTimeout(this._endTimer); this._endTimer = 0; }
  }
}

// ---------- Player ----------
export class Player {
  constructor() {
    this.queue = [];
    this.index = -1;
    this.playing = false;
    this.shuffle = false;
    this.repeat = "off"; // off | all | one
    this.volume = 0.8;
    this.onChange = null; // callback({...state})
    this.ctx = null;
    this.master = null;
    this.gen = null;
    this.audioEl = null;
    this.likeFn = null; // (track) => boolean, dipanggil untuk update tombol like
    this._audioTimer = 0;
    this.resumePos = null; // {id, sec} posisi jeda agar play resume lanjut
    // fitur lanjutan: crossfade, sleep timer, manipulasi queue
    this.crossfade = false;
    this.autoplay = true; // lanjutkan radio saat antrean habis (mirip Spotify)
    this.onQueueEnd = null; // (track) => void, dipanggil saat antrean habis & autoplay aktif
    this.fadeMs = 700;   // durasi fade (ms)
    this._prevTrackId = null; // id lagu sebelum pindah (untuk crossfade)
    this._sleepIv = null;
    this.sleepRemain = 0; // sisa detik sleep timer
    this.onTrackEnd = null; // (track, detik) dipanggil sebelum pindah dari lagu berputar
    this._loadPrefs();
  }

  _loadPrefs() {
    try {
      const p = JSON.parse(localStorage.getItem("sf_prefs") || "{}");
      if (typeof p.volume === "number") this.volume = Math.min(1, Math.max(0, p.volume));
      this.shuffle = !!p.shuffle;
      if (p.repeat === "off" || p.repeat === "all" || p.repeat === "one") this.repeat = p.repeat;
      this.crossfade = !!p.crossfade;
      this.autoplay = p.autoplay !== false;
    } catch {}
  }
  _savePrefs() {
    try {
      localStorage.setItem("sf_prefs", JSON.stringify({
        volume: this.volume, shuffle: this.shuffle, repeat: this.repeat, crossfade: this.crossfade,
        autoplay: this.autoplay,
      }));
    } catch {}
  }

  _ensureCtx() {
    if (this.ctx) return;
    this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volume;
    const comp = this.ctx.createDynamicsCompressor();
    this.master.connect(comp); comp.connect(this.ctx.destination);
    this.gen = new MusicGenerator(this.ctx, this.master);
  }

  current() { return this.queue[this.index] || null; }

  setQueue(tracks, startIndex = 0, autoplay = true) {
    this.queue = tracks.slice();
    this.resumePos = null;
    this._prevTrackId = null; // queue baru = transisi bersih
    this.index = startIndex;
    if (autoplay) this.play(true);
    else this._emit();
  }

  async play(force = false) {
    const track = this.current();
    if (!track) return;
    this._ensureCtx();
    // crossfade: turunkan volume sumber lama sebelum ganti, naikkan lagi setelah mulai.
    const wantFade = this.crossfade && this._prevTrackId && this._prevTrackId !== track.id && this.playing;
    if (wantFade) await this._fadeMaster(0.0001, this.fadeMs / 2);
    this._disposePlayback();
    this.playing = true;
    this._endHandler = () => {
      if (this.repeat === "one") { this.seekTo(0); this.play(); }
      else this.next(false);
    };

    const resume = this.resumePos && this.resumePos.id === track.id ? this.resumePos.sec : 0;
    const dur = this.getDuration();
    const seek = Math.max(0, Math.min(track.seek || resume, dur > 0 ? dur : Infinity));
    this.resumePos = null;

    if (track.src) {
      // file lokal
      const el = new Audio();
      el.src = track.src;
      el.volume = this.volume;
      el.currentTime = seek;
      el.play().catch(() => this._notify("Gagal memutar lagu ini"));
      this.audioEl = el;
      this._audioTimer = setInterval(() => this._emit(), 500);
      el.addEventListener("ended", () => {
        clearInterval(this._audioTimer);
        this._endHandler();
      });
      el.addEventListener("error", () => {
        // file gagal dimuat → hentikan status putar & lanjut, jangan membeku
        clearInterval(this._audioTimer);
        this._audioTimer = 0;
        this.playing = false;
        this._notify("File audio gagal dimuat");
        this.next(false);
      });
      if (!track.dur) {
        el.addEventListener("loadedmetadata", () => { track.dur = el.duration; this._emit(); });
      }
    } else {
      // generator sintetis
      this.gen.start(track.seed, track.dur, seek);
      this.gen.onEnd = () => { clearInterval(this._audioTimer); this._audioTimer = 0; this._endHandler(); };
      this._audioTimer = setInterval(() => this._emit(), 500);
    }

    if (wantFade) setTimeout(() => this._fadeMaster(this.volume, this.fadeMs / 2), 30);
    this._emit();
  }

  _disposePlayback() {
    if (this._audioTimer) { clearInterval(this._audioTimer); this._audioTimer = 0; }
    if (this.gen) this.gen.stop();
    if (this.audioEl) { this.audioEl.pause(); this.audioEl = null; }
  }

  // fade gain master secara halus (dipakai crossfade)
  _fadeMaster(to, ms) {
    return new Promise((resolve) => {
      const g = this.master;
      if (!g || !g.gain) return resolve();
      const t0 = this.ctx.currentTime;
      const from = g.gain.value;
      try {
        g.gain.cancelScheduledValues(t0);
        g.gain.setValueAtTime(Math.max(from, 0.0001), t0);
        g.gain.exponentialRampToValueAtTime(Math.max(to, 0.0001), t0 + ms / 1000);
      } catch (e) {}
      setTimeout(resolve, ms);
    });
  }

  toggleCrossfade() { this.crossfade = !this.crossfade; this._savePrefs(); return this.crossfade; }

  getQueue() { return this.queue.map((t, i) => ({ ...t, index: i })); }

  jumpTo(i) {
    if (i < 0 || i >= this.queue.length) return;
    this.resumePos = null;
    this._prevTrackId = null;
    this.index = i;
    this.play();
  }

  removeTrack(i) {
    if (i < 0 || i >= this.queue.length) return;
    this.queue.splice(i, 1);
    if (!this.queue.length) { this.pause(); this.index = -1; }
    else if (i < this.index) this.index--;
    else if (i === this.index) { this.index = Math.min(i, this.queue.length - 1); this._prevTrackId = null; this.play(); }
    this._emit();
  }

  moveTrack(from, to) {
    if (from < 0 || from >= this.queue.length || to < 0 || to >= this.queue.length) return;
    const [t] = this.queue.splice(from, 1);
    this.queue.splice(to, 0, t);
    this._emit();
  }

  setSleepTimer(min) {
    this.clearSleepTimer();
    if (!min || min <= 0) return;
    this.sleepRemain = min * 60;
    this._sleepIv = setInterval(() => {
      this.sleepRemain--;
      if (this.sleepRemain <= 0) { this.clearSleepTimer(); this.pause(); }
    }, 1000);
  }

  clearSleepTimer() {
    if (this._sleepIv) { clearInterval(this._sleepIv); this._sleepIv = null; }
    this.sleepRemain = 0;
  }

  toggle() {
    if (!this.current()) return;
    if (this.playing) {
      this.pause();
    } else {
      if (this.ctx && this.ctx.state === "suspended") this.ctx.resume();
      this.play();
    }
  }

  pause() {
    const t = this.current();
    if (t && this.playing) this.resumePos = { id: t.id, sec: this.getElapsed() };
    this.playing = false;
    if (this._audioTimer) { clearInterval(this._audioTimer); this._audioTimer = 0; }
    if (this.audioEl) this.audioEl.pause();
    if (this.gen) this.gen.stop();
    this._emit();
  }

  next(manual = true) {
    const q = this.queue;
    if (!q.length) return;
    this.resumePos = null;
    if (this.repeat === "one" && this.playing && manual) { this.seekTo(0); this.play(); return; }
    if (this.playing && this.current() && this.onTrackEnd) this.onTrackEnd(this.current(), this.getElapsed());
    let ni;
    if (this.shuffle) {
      if (q.length === 1) ni = 0;
      else { do { ni = Math.floor(Math.random() * q.length); } while (ni === this.index); }
    } else {
      ni = this.index + 1;
      if (ni >= q.length) {
        if (this.repeat === "all") ni = 0;
        else if (this.autoplay && this.onQueueEnd && this.playing) {
          const last = q[this.index];
          this.pause();
          this.index = q.length - 1;
          this.onQueueEnd(last);
          return;
        }
        else { this.pause(); this.index = q.length - 1; this._emit(); return; }
      }
    }
    this.index = ni;
    this._prevTrackId = q[this.index] ? q[this.index].id : null;
    this.play();
  }

  prev() {
    if (!this.queue.length) return;
    this.resumePos = null;
    if (this.getElapsed() > 3) { this.seekTo(0); return; }
    if (this.playing && this.current() && this.onTrackEnd) this.onTrackEnd(this.current(), this.getElapsed());
    this._prevTrackId = this.queue[this.index] ? this.queue[this.index].id : null;
    this.index = this.index <= 0 ? this.queue.length - 1 : this.index - 1;
    this.play();
  }

  getElapsed() {
    if (this.audioEl) return this.audioEl.currentTime || 0;
    if (this.gen) return this.gen.getElapsed();
    return 0;
  }
  getDuration() {
    const t = this.current(); if (!t) return 0;
    if (this.audioEl && this.audioEl.duration) return this.audioEl.duration;
    return t.dur || 0;
  }

  seekTo(sec) {
    const t = this.current(); if (!t) return;
    this.resumePos = null;
    if (this.audioEl) { this.audioEl.currentTime = sec; }
    else if (this.gen) { this.gen.seek(sec); }
    this._emit();
  }
  seekFrac(f) { this.seekTo(f * this.getDuration()); }

  setVolume(v) {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
    if (this.audioEl) this.audioEl.volume = v;
    this._savePrefs();
    this._emit();
  }

  toggleShuffle() { this.shuffle = !this.shuffle; this._savePrefs(); this._emit(); }
  cycleRepeat() {
    this.repeat = this.repeat === "off" ? "all" : this.repeat === "all" ? "one" : "off";
    this._savePrefs();
    this._emit();
  }

  _notify(msg) { this.onNotify && this.onNotify(msg); }

  _emit() {
    if (this.onChange) {
      const t = this.current();
      this.onChange({
        track: t,
        playing: this.playing,
        shuffle: this.shuffle,
        repeat: this.repeat,
        elapsed: this.getElapsed(),
        duration: this.getDuration(),
        volume: this.volume,
        liked: t ? (this.likeFn ? this.likeFn(t.id) : false) : false,
      });
    }
  }
}
