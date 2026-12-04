// ui/tauri-bridge.js — defines window.api on top of Tauri's invoke().
// Loaded BEFORE the module scripts. When running inside Electron (dev), the preload
// bridge already defines window.api, so this override only applies when a Tauri
// global (window.__TAURI__) is present.
(function () {
  if (typeof window === 'undefined') return;
  var inv = window.__TAURI__ && window.__TAURI__.core && window.__TAURI__.core.invoke;
  if (typeof inv !== 'function') return;

  window.api = {
    suggest: function (input) { return inv('suggest', { input: input }); },
    search: function (q, kind) { return inv('search', { q: q, kind: kind }); },
    home: function () { return inv('home'); },
    explore: function () { return inv('explore'); },
    stream: async function (videoId, opts) {
      var r = await inv('stream', { videoId: videoId, opts: opts });
      if (!r.ok) throw new Error(r.error || 'stream failed');
      return r;
    },
    upnext: function (videoId) { return inv('upnext', { videoId: videoId }); },
    album: function (id) { return inv('album', { id: id }); },
    playlist: function (id) { return inv('playlist', { id: id }); },
    artist: function (id) { return inv('artist', { id: id }); },
    lyrics: function (videoId) { return inv('lyrics', { videoId: videoId }); },
    importPlaylist: function (text) { return inv('importPlaylist', { text: text }); },
    download: function (song) { return inv('download', { song: song }); },
    downloads: function () { return inv('downloads'); },
    versions: function () { return inv('versions'); },
    offline: function () { return inv('offline'); },
  };
})();
