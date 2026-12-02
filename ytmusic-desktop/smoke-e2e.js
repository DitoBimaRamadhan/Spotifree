// End-to-end: search a real song, then acquire a playable stream (mirrors main.js).
const { Innertube, Platform } = await import('youtubei.js');
Platform.shim.eval = async (data) => new Function(data.output)();

const browse = await Innertube.create({ retrieve_player: false });
const res = await browse.music.search('coldplay paradise', { type: 'song' });
const s = res.songs?.contents?.[0];
if (!s?.id) { console.log('NO SONG'); process.exit(1); }
console.log('song:', s.title, '| id =', s.id);

const CLIENTS = ['IOS', 'ANDROID', 'TV', 'YTMUSIC', 'WEB'];
const playSession = await Innertube.create({});
let url = null, mime = null;
for (const client of CLIENTS) {
  try {
    const format = await playSession.getStreamingData(s.id, { type: 'audio', quality: 'best', format: 'mp4', client });
    if (format.url) { const p = await fetch(format.url, { headers: { Range: 'bytes=0-1' } }); if (p.ok) { url = format.url; mime = format.mime_type; console.log('STREAM OK client=', client, 'mime=', mime, 'probe=', p.status); break; } }
  } catch (e) { console.log('client', client, 'fail:', String(e?.message || e).slice(0, 80)); }
}
if (!url) { console.log('NO STREAM'); process.exit(2); }
console.log('url head =', url.slice(0, 90));
process.exit(0);
