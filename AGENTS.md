# AGENTS.md

## Project

- Static HTML/CSS website.
- Site language: id.

## Development

- Open `index.html` with Live Server or press F5 to preview locally.
- Edit HTML and CSS directly; no compilation step required.

## File structure

- HTML files: `desktop_repo/index.html`, `index.html`
- CSS files: `css/style.css`
- Scripts: `desktop/main.js`, `js/app.js`, `js/audio.js`, `js/data.js`, `js/history.js`, `js/radio.js`, `ytmusic-desktop/main.js`, `ytmusic-desktop/preload.js`, `ytmusic-desktop/smoke-e2e.js`, `ytmusic-desktop/smoke-stream.js`, `ytmusic-desktop/smoke-yt.js`

## Source entry points

- `index.html` (96 lines) — ES module script, loads scripts.

## Related instruction files

- Also check `DESIGN.md` when the task touches matching tooling or design behavior.

## Key Conventions

- Navigation uses anchor links to `#section-id` within `index.html`.
- Keep assets local; no external dependencies or CDN links unless strictly necessary.

## Comment style

- Never place comments on the first two lines of a source file; start with imports or declarations.
- Prefer concise section headings such as `// ── Constants ──` or a three-line banner for major sections so files remain easy to scan.
- Use JSDoc blocks only when an API, intent, edge case, or constraint needs explanation; do not restate the code.

## Boundaries

- Do not add build tools or `package.json` unless explicitly requested.
- Do not introduce JavaScript frameworks; the project is vanilla HTML/CSS.
