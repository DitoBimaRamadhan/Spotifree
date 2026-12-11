// lib/ytmusic.js — YouTube Music integration layer (youtubei.js).
// Mirrors zyx's src/music/ytmusic.ts + ytCache.ts: two sessions (browse/play),
// client fallback chain, URL probe, up-next radio, timed lyrics.
//
// Electron-free: cache dir is passed in by the host (main.js).

const fs = require('fs');
const path = require('path');

let yt = null;
async function loadYt() {
  if (!yt) yt = await import('youtubei.js');
  return yt;
}

// --- File cache for analysed YouTube players (speeds up session creation) ---
function makeCache(cacheDir) {
  return class FileCache {
    constructor() { this.cache_dir = cacheDir; }
    _f(key) { return path.join(cacheDir, String(key).replace(/[^a-zA-Z0-9._-]/g, '_')); }
    async get(key) { try { const f = this._f(key); return fs.existsSync(f) ? fs.readFileSync(f).buffer : undefined; } catch { return undefined; } }
    async set(key, value) { try { fs.mkdirSync(cacheDir, { recursive: true }); fs.writeFileSync(this._f(key), Buffer.from(value)); } catch {} }
    async remove(key) { try { fs.rmSync(this._f(key), { force: true }); } catch {} }
  };
}

function createClient(cacheDir) {
  const Cache = makeCache(cacheDir || path.join(require('os').tmpdir(), 'ytmusic-cache'));
  let browsePromise = null;
  let sessionPromise = null;
  let sessionReady = false;

  async function getBrowseSession() {
    if (!browsePromise) {
      browsePromise = (async () => {
        const { Innertube } = await loadYt();
        return Innertube.create({ retrieve_player: false });
      })();
      browsePromise.catch(() => { browsePromise = null; });
    }
    return browsePromise;
  }

  async function getSession() {
    if (!sessionPromise) {
      sessionPromise = (async () => {
        const { Innertube, Platform } = await loadYt();
        Platform.shim.eval = async (data) => new Function(data.output)();
        const inst = await Innertube.create({ cache: new Cache() });
        sessionReady = true;
        return inst;
      })();
      sessionPromise.catch(() => { sessionPromise = null; });
    }
    return sessionPromise;
  }

  const hasSession = () => sessionReady;

  // --- helpers ---
  const str = (v) => (v == null ? '' : typeof v === 'string' ? v : (v.toString?.() ?? ''));
  const lastThumb = (v) => { const arr = Array.isArray(v) ? v : (v?.contents ?? []); return arr[arr.length - 1]?.url; };
  const artistsOf = (n) => n?.artists?.map((a) => a.name).join(', ') || n?.author?.name || n?.authors?.map((a) => a.name).join(', ') || '';
  function songFrom(n) {
    if (!n || !n.id) return null;
    // duration: from the search index this is seconds; guard against missing/garbage values
    const sec = n.duration?.seconds;
    const duration = Number.isFinite(sec) && sec > 0 ? sec : undefined;
    return { id: n.id, title: str(n.title) || '(untitled)', artist: artistsOf(n), album: n.album?.name, duration, thumb: lastThumb(n.thumbnails) };
  }
  const CARD_KINDS = ['song', 'video', 'album', 'playlist', 'artist'];
  function toCard(n) {
    if (!n || (n.type !== 'MusicTwoRowItem' && n.type !== 'MusicResponsiveListItem')) return null;
    const kind = n.item_type;
    if (!CARD_KINDS.includes(kind) || !n.id) return null;
    const title = str(n.title) || str(n.name);
    const artist = artistsOf(n);
    const thumb = n.type === 'MusicTwoRowItem' ? lastThumb(n.thumbnail) : lastThumb(n.thumbnails);
    const playable = kind === 'song' || kind === 'video';
    return { kind, id: n.id, title, subtitle: str(n.subtitle) || artist, thumb, song: playable ? { id: n.id, title, artist, duration: n.duration?.seconds, thumb } : undefined };
  }
  function toShelves(sections) {
    const out = [];
    for (const s of sections ?? []) {
      if (s?.type !== 'MusicCarouselShelf') continue;
      const cards = (s.contents ?? []).map(toCard).filter(Boolean);
      if (cards.length) out.push({ title: str(s.header?.title) || 'YouTube Music', cards });
    }
    return out;
  }
  function songsFrom(items) { const out = []; for (const n of items ?? []) { const s = songFrom(n); if (s) out.push(s); } return out; }

  // --- streaming ---
  function withTimeout(p, ms, what) {
    return new Promise((resolve, reject) => {
      const id = setTimeout(() => reject(new Error(`${what}: timed out ${ms / 1000}s`)), ms);
      p.then((v) => { clearTimeout(id); resolve(v); }, (e) => { clearTimeout(id); reject(e); });
    });
  }
  const CLIENT_TIMEOUT = 7000;
  const CLIENTS = ['WEB', 'YTMUSIC', 'IOS', 'ANDROID', 'TV'];

  // Session creation does network I/O; a transient "fetch failed" here used to
  // escape the IPC boundary as a raw TypeError. Retry once, then report cleanly.
  async function ensurePlaySession() {
    let lastErr;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return await withTimeout(getSession(), hasSession() ? 15000 : 45000, 'create session');
      } catch (e) {
        lastErr = e;
        sessionPromise = null; // drop the failed promise so the retry rebuilds it
      }
    }
    const cause = lastErr?.cause ? ` (cause: ${lastErr.cause.code || lastErr.cause.message || lastErr.cause})` : '';
    throw new Error(`session failed: ${String(lastErr?.message || lastErr).slice(0, 120)}${cause}`);
  }

  async function getAudio(videoId) {
    const inst = await ensurePlaySession();
    const errors = [];
    const start = Date.now();
    let fallback = null; // kandidat pertama yg lulus probe kepala (perilaku lama)
    for (const client of CLIENTS) {
      if (Date.now() - start > 25000) break;
      try {
        const format = await withTimeout(inst.getStreamingData(videoId, { type: 'audio', quality: 'best', format: 'mp4', client }), CLIENT_TIMEOUT, 'get stream');
        const url = format?.url;
        if (!url) throw new Error('no url');
        const ctrl = new AbortController();
        let probe;
        try {
          probe = await withTimeout(fetch(url, { headers: { Range: 'bytes=0-1' }, signal: ctrl.signal }), CLIENT_TIMEOUT, 'probe');
        } catch (e) {
          ctrl.abort();
          throw e;
        }
        if (!probe.ok) throw new Error(`HTTP ${probe.status}`);
        const entry = { url, client, mime: format.mime_type, host: new URL(url).host };
        if (!fallback) fallback = entry;
        // Beberapa URL googlevideo hanya melayani segmen awal (~1 MB) — secara
        // meminta di atasnya dapat 403 → lagu terpotong sebelum durasi penuh.
        // Pastikan URL bisa melayani seluruh berkas: probe range dekat-akhir.
        const cr = probe.headers.get('content-range') || '';
        const totalM = cr.match(/\/(\d+)/);
        const total = totalM ? Number(totalM[1]) : null;
        if (total && total > 16) {
          const t0 = total - 2;
          const tctrl = new AbortController();
          try {
            const tail = await withTimeout(fetch(url, { headers: { Range: `bytes=${t0}-${t0 + 1}` }, signal: tctrl.signal }), 6000, 'tail probe');
            if (tail.ok) return entry; // URL full-capable → pakai ini
          } catch { tctrl.abort(); /* lanjut klien berikut */ }
        }
      } catch (e) { errors.push(`${client}: ${String(e?.message || e).slice(0, 120)}`); }
    }
    if (fallback) return fallback;
    throw new Error('Tidak ada klien yang menghasilkan stream.\n' + errors.join('\n'));
  }

  // --- browse data ---
  async function getHomeShelves() { const i = await getBrowseSession(); const f = await i.music.getHomeFeed(); return toShelves(f.sections); }
  async function getExploreShelves() { const i = await getBrowseSession(); const e = await i.music.getExplore(); return toShelves(e.sections); }

  async function getUpNext(videoId) {
    const i = await getBrowseSession();
    const panel = await i.music.getUpNext(videoId, true);
    const out = [];
    for (const raw of (panel?.contents ?? [])) {
      const v = raw?.type === 'PlaylistPanelVideoWrapper' ? raw.primary : raw;
      if (!v || v.type !== 'PlaylistPanelVideo' || !v.video_id) continue;
      const thumbs = v.thumbnail ?? [];
      out.push({ id: v.video_id, title: str(v.title), artist: v.artists?.map((a) => a.name).join(', ') || v.author || '', album: v.album?.name, duration: v.duration?.seconds, thumb: thumbs[thumbs.length - 1]?.url });
    }
    return out;
  }

  async function getCollection(kind, id) {
    const i = await getBrowseSession();
    if (kind === 'album') {
      const a = await i.music.getAlbum(id);
      const h = a.header; const thumb = lastThumb(h?.thumbnail);
      const songs = songsFrom(a.contents).map((s) => ({ ...s, thumb: s.thumb ?? thumb, album: s.album ?? str(h?.title) }));
      return { title: str(h?.title), subtitle: str(h?.subtitle), thumb, songs };
    }
    const p = await i.music.getPlaylist(id);
    const h = p.header;
    let songs = songsFrom(p.items); let page = p;
    for (let k = 0; k < 2 && page.has_continuation && songs.length < 200; k++) {
      try { page = await page.getContinuation(); songs = songs.concat(songsFrom(page.items)); } catch { break; }
    }
    return { title: str(h?.title), subtitle: str(h?.subtitle) || str(h?.second_subtitle), thumb: lastThumb(h?.thumbnail), songs };
  }

  async function getArtist(id) {
    const i = await getBrowseSession();
    const a = await i.music.getArtist(id);
    const h = a.header;
    const thumb = lastThumb(h?.thumbnail?.contents ?? h?.thumbnail) ?? lastThumb(h?.foreground_thumbnail);
    const sections = a.sections ?? [];
    const songShelf = sections.find((s) => s?.type === 'MusicShelf');
    return { name: str(h?.title), thumb, songs: songsFrom(songShelf?.contents).slice(0, 10), shelves: toShelves(sections) };
  }

  async function getSuggestions(input) {
    const i = await getBrowseSession();
    const sections = await i.music.getSearchSuggestions(input);
    const queries = []; const items = [];
    for (const section of sections) for (const node of section.contents) {
      if (node.type === 'SearchSuggestion' || node.type === 'HistorySuggestion') { const qq = String(node.suggestion ?? ''); if (qq && !queries.includes(qq)) queries.push(qq); continue; }
      if (node.type !== 'MusicResponsiveListItem') continue;
      const kind = node.item_type;
      if (!['song', 'video', 'artist', 'album', 'playlist'].includes(kind) || !node.id) continue;
      items.push({ kind, id: node.id, title: str(node.title) || str(node.name), subtitle: str(node.subtitle) || artistsOf(node), thumb: lastThumb(node.thumbnails), song: songFrom(node) });
    }
    return { queries, items };
  }

  async function searchMusic(query, kind) {
    const out = { songs: [], videos: [], albums: [], artists: [], top: undefined };
    const i = await getBrowseSession();
    const collect = (nodes) => {
      for (const n of nodes ?? []) {
        if (n?.type !== 'MusicResponsiveListItem' || !n.id) continue;
        const s = songFrom(n); if (!s) continue;
        if (n.item_type === 'song') { if (!out.songs.some((x) => x.id === n.id)) out.songs.push(s); }
        else if (n.item_type === 'video') { if (!out.videos.some((x) => x.id === n.id)) out.videos.push(s); }
        else if (['album', 'artist', 'playlist'].includes(n.item_type)) {
          const list = n.item_type === 'album' ? out.albums : n.item_type === 'artist' ? out.artists : null;
          if (list && !list.some((x) => x.id === n.id)) list.push({ kind: n.item_type, id: n.id, title: str(n.title), subtitle: str(n.subtitle) || artistsOf(n), thumb: lastThumb(n.thumbnails) });
        }
      }
    };
    // paginate the search index: walk continuation pages (each ~20 items) until ~2 pages
    const filtered = async (type) => {
      let res = await i.music.search(query, { type });
      const sweep = () => { for (const section of res.contents ?? []) if (section?.type === 'MusicShelf') collect(section.contents); };
      sweep();
      for (let k = 0; k < 2 && res?.has_continuation; k++) {
        try { res = await res.getContinuation(); sweep(); } catch { break; }
      }
    };
    if (kind === 'song') { await Promise.all([filtered('song').catch(() => {}), filtered('video').catch(() => {})]); return out; }
    if (kind === 'album' || kind === 'artist') { await filtered(kind).catch(() => {}); return out; }
    let res = await i.music.search(query);
    const sweepAll = () => {
      for (const section of res.contents ?? []) {
        // search 'all' (tak difilter) menghasilkan MusicCardShelf + ItemSection
        // (bukan MusicShelf) — tanpa ItemSection hasil nyata diabaikan.
        if (section?.type === 'MusicCardShelf' || section?.type === 'MusicShelf' || section?.type === 'ItemSection')
          collect(section.contents);
      }
    };
    sweepAll();
    for (let k = 0; k < 2 && res?.has_continuation; k++) {
      try { res = await res.getContinuation(); sweepAll(); } catch { break; }
    }
    return out;
  }

  async function searchSongs(query) {
    const i = await getBrowseSession();
    const res = await i.music.search(query, { type: 'song' });
    return songsFrom(res.songs?.contents ?? []);
  }

  async function getYTLyrics(videoId) {
    try {
      const i = await getBrowseSession();
      const next = await i.actions.execute('/next', { videoId, client: 'YTMUSIC' });
      const m = JSON.stringify(next?.data ?? {}).match(/"browseId":"(MPLYt[^"]+)"/);
      if (!m) return null;
      const client = i.session?.context?.client ?? {};
      const res = await fetch('https://music.youtube.com/youtubei/v1/browse?prettyPrint=false', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(client.visitorData ? { 'X-Goog-Visitor-Id': client.visitorData } : {}) },
        body: JSON.stringify({ context: { client: { clientName: 'ANDROID_MUSIC', clientVersion: '7.21.50', hl: client.hl ?? 'en', gl: client.gl ?? 'US', ...(client.visitorData ? { visitorData: client.visitorData } : {}) } }, browseId: m[1] }),
      });
      if (!res.ok) return null;
      const d = await res.json();
      const data = d?.contents?.elementRenderer?.newElement?.type?.componentType?.model?.timedLyricsModel?.lyricsData;
      const raw = data?.timedLyricsData;
      if (!Array.isArray(raw) || !raw.length) return null;
      const timed = raw.every((x) => x?.cueRange?.startTimeMilliseconds != null);
      return { synced: timed, lines: raw.map((x) => ({ t: timed ? Number(x.cueRange.startTimeMilliseconds) / 1000 : null, text: String(x?.lyricLine ?? '').trim() })), source: String(data?.sourceMessage ?? 'YouTube Music') };
    } catch { return null; }
  }

  return {
    getHomeShelves, getExploreShelves, getUpNext, getCollection, getArtist,
    getSuggestions, searchMusic, searchSongs, getAudio, getYTLyrics,
  };
}

module.exports = { createClient };
