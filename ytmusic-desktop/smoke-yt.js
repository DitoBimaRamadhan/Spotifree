// Live smoke test: youtubei.js browse session + search (mirrors main.js).
const { Innertube, Platform } = await import('youtubei.js');
Platform.shim.eval = async (data) => new Function(data.output)();

const t0 = Date.now();
const yt = await Innertube.create({ retrieve_player: false });
console.log('browse session ok in', Date.now() - t0, 'ms');

const q = process.argv[2] || 'coldplay paradise';
const res = await yt.music.search(q, { type: 'song' });
const items = res.songs?.contents ?? [];
console.log('search', JSON.stringify(q), '->', items.length, 'results');
if (items[0]) {
  const s = items[0];
  console.log('first:', s.title, '|', s.artists?.map((a) => a.name).join(', '), '|', s.duration?.seconds + 's');
}
