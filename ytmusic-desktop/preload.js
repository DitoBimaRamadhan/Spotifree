// preload — exposes a safe API bridge to the renderer.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  suggest: (input) => ipcRenderer.invoke('suggest', input),
  search: (q, kind) => ipcRenderer.invoke('search', q, kind),
  home: () => ipcRenderer.invoke('home'),
  explore: () => ipcRenderer.invoke('explore'),
  stream: async (videoId, opts) => {
    const r = await ipcRenderer.invoke('stream', videoId, opts);
    if (!r.ok) throw new Error(r.error || 'stream failed');
    return r;
  },
  upnext: (videoId) => ipcRenderer.invoke('upnext', videoId),
  album: (id) => ipcRenderer.invoke('album', id),
  playlist: (id) => ipcRenderer.invoke('playlist', id),
  artist: (id) => ipcRenderer.invoke('artist', id),
  lyrics: (videoId) => ipcRenderer.invoke('lyrics', videoId),
  importPlaylist: (text) => ipcRenderer.invoke('importPlaylist', text),
  download: (song) => ipcRenderer.invoke('download', song),
  downloads: () => ipcRenderer.invoke('downloads'),
  versions: () => ipcRenderer.invoke('versions'),
  offline: () => ipcRenderer.invoke('offline'),
  offlineReady: () => ipcRenderer.invoke('offlineReady'),
  pickLocalFiles: () => ipcRenderer.invoke('pickLocalFiles'),
});
