# AGENTS.md

## Project

- Desktop app (Electron) — YouTube Music powered, Spotify-style UI.
- UI language: id.

## Development

- Jalankan `npm start` di `ytmusic-desktop/` (Electron).
- Build installer: `npm run dist` (electron-builder, target nsis).

## File structure

- HTML: `ytmusic-desktop/ui/index.html`
- CSS: `ytmusic-desktop/ui/css/style.css`
- Scripts: `ytmusic-desktop/main.js`, `ytmusic-desktop/preload.js`, `ytmusic-desktop/lib/ytmusic.js`, `ytmusic-desktop/lib/sidecar.js`, `ytmusic-desktop/lib/downloader.js`, `ytmusic-desktop/lib/streamfile.js`, `ytmusic-desktop/lib/spotifyImport.js`, `ytmusic-desktop/ui/js/app.js`, `ytmusic-desktop/ui/js/views.js`, `ytmusic-desktop/ui/js/player.js`, `ytmusic-desktop/smoke-*.js`

## Source entry points

- `ytmusic-desktop/main.js` — Electron main process; renderer = `ui/index.html`.

## Related instruction files

- Also check `DESIGN.md` when the task touches matching tooling or design behavior.

## Key Conventions

- Navigation uses anchor links to `#section-id` within `ui/index.html`.
- Keep assets local; no external dependencies or CDN links unless strictly necessary.

## Comment style

- Never place comments on the first two lines of a source file; start with imports or declarations.
- Prefer concise section headings such as `// ── Constants ──` or a three-line banner for major sections so files remain easy to scan.
- Use JSDoc blocks only when an API, intent, edge case, or constraint needs explanation; do not restate the code.

## Boundaries

- Do not add build tools or `package.json` unless explicitly requested.
- Do not introduce JavaScript frameworks; the project is vanilla HTML/CSS.
