// Copies web assets from repo root (single source of truth) into ./web
// for bundling into the packaged app. Run before electron-builder (predist).
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..'); // repo root
const OUT = path.resolve(__dirname, '..', 'web');

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
fs.copyFileSync(path.join(ROOT, 'index.html'), path.join(OUT, 'index.html'));
fs.cpSync(path.join(ROOT, 'css'), path.join(OUT, 'css'), { recursive: true });
fs.cpSync(path.join(ROOT, 'js'), path.join(OUT, 'js'), { recursive: true });
console.log('web assets copied to', OUT);
