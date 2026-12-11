// lib/sidecar.js — JSON-lines RPC server wrapping lib/ytmusic.js.
// Protocol: one request per line on stdin -> one response per line on stdout.
//   req:  {"id":1,"method":"searchMusic","params":[q,"song"]}
//   resp: {"id":1,"ok":true,"result":...} | {"id":1,"ok":false,"error":"..."}
// Logs go to stderr only; stdout carries nothing but protocol.
'use strict';
const readline = require('readline');
const path = require('path');
const { createClient } = require('./ytmusic.js');

const cacheDir = path.join(require('os').tmpdir(), 'ytmusic-sidecar-cache');
const yt = createClient(cacheDir);

const METHODS = new Set([
  'getHomeShelves', 'getExploreShelves', 'getUpNext', 'getCollection', 'getArtist',
  'getSuggestions', 'searchMusic', 'searchSongs', 'getAudio', 'getYTLyrics',
]);

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  let req;
  try { req = JSON.parse(line); } catch { return; }
  const { id, method, params } = req;
  if (!METHODS.has(method)) {
    process.stdout.write(JSON.stringify({ id, ok: false, error: `method tak dikenal: ${method}` }) + '\n');
    return;
  }
  const args = Array.isArray(params) ? params : params == null ? [] : [params];
  Promise.resolve()
    .then(() => yt[method](...args))
    .then((result) => process.stdout.write(JSON.stringify({ id, ok: true, result }) + '\n'))
    .catch((e) => process.stdout.write(JSON.stringify({ id, ok: false, error: String(e?.message || e) }) + '\n'));
});
