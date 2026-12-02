// Live test: play session + getStreamingData + URL probe (mirrors main.js getAudio).
const { Innertube, Platform } = await import('youtubei.js');
Platform.shim.eval = async (data) => new Function(data.output)();

const t0 = Date.now();
const yt = await Innertube.create({});
console.log('play session ok in', Date.now() - t0, 'ms');

const id = process.argv[2] || 'Kx7B-XvmFtE'; // Believer (IMAGINE DRAGONS) — playable
const t1 = Date.now();
const format = await yt.getStreamingData(id, { type: 'audio', quality: 'best', format: 'mp4', client: 'IOS' });
console.log('stream in', Date.now() - t1, 'ms | mime =', format.mime_type, '| has url =', !!format.url);
if (!format.url) { console.log('NO URL'); process.exit(1); }
const probe = await fetch(format.url, { headers: { Range: 'bytes=0-1' } });
console.log('probe HTTP', probe.status, '| content-type =', probe.headers.get('content-type'));
process.exit(0);
