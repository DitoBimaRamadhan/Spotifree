// Headless smoke test: serves the bundled web/ folder exactly like main.js
// and confirms the page loads and its ES modules execute (no CSP/404 breakage).
const { app, BrowserWindow } = require('electron');
const path = require('path');
const http = require('http');
const fs = require('fs');

const WEB_ROOT = path.resolve(__dirname, '..', 'web');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.webm': 'video/webm',
};

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "connect-src 'self' https://api.jamendo.com https://itunes.apple.com",
  "img-src 'self' data: https:",
  "media-src 'self' blob: https:",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join('; ');

const server = http.createServer((req, res) => {
  const pathname = decodeURIComponent(req.url.split('?')[0]);
  const filePath = path.normalize(path.join(WEB_ROOT, pathname === '/' ? '/index.html' : pathname));
  fs.stat(filePath, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); res.end(); return; }
    const type = MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type, 'Content-Security-Policy': CSP });
    fs.createReadStream(filePath).pipe(res);
  });
});

app.whenReady().then(() => server.listen(0, '127.0.0.1', () => {
  const port = server.address().port;
  const win = new BrowserWindow({
    show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.webContents.on('did-fail-load', (_e, code, desc) => {
    console.log('LOAD_FAIL', code, desc);
    app.exit(1);
  });
  win.webContents.on('did-finish-load', async () => {
    const r = await win.webContents.executeJavaScript(`({
      title: document.title,
      modules: document.querySelectorAll('script[type="module"]').length,
      bodyChildren: document.body.querySelectorAll('.rail, .content, .playerbar').length
    })`);
    console.log('RESULT', JSON.stringify(r));
    const ok = r.title.includes('Spotifree') && r.modules === 3 && r.bodyChildren === 3;
    app.exit(ok ? 0 : 2);
  });
  win.loadURL(`http://127.0.0.1:${port}/index.html`);
}));

app.on('window-all-closed', () => {});
