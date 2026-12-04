# Electron → Rust

## What the dependency does

Electron 36 is the desktop shell in `ytmusic-desktop/`. From `main.js` (367 lines):

- **BrowserWindow** — creates the app window, loads the renderer HTML/CSS/JS.
- **IPC** — `ipcMain.handle(...)` for ~16 channels; `preload.js` exposes them to the renderer via `contextBridge.exposeInMainWorld('api', ...)`.
- **Custom protocol** — `protocol.registerSchemesAsPrivileged` registers a `spotdl` scheme (standard/secure/stream) used to serve audio.
- **net** — network primitives (plus a runtime patch raising undici's `maxHeaderSize` to 256 KB because YouTube sends ~18 KB response headers that Electron's bundled Node caps at 16 KB).
- Also runs Node-first code that the shell hosts: `lib/ytmusic.js` (youtubei.js), `lib/downloader.js` (yt-dlp), a streamfile server, and a file cache.

## Candidate Rust replacements

| Replacement | Type | Reuses existing web UI? | Notes |
|---|---|---|---|
| **Tauri v2** | Rust core + system webview (WebView2 on Windows) | **Yes, near drop-in** | Closest analog. The only path that keeps today's HTML/CSS/JS renderer. |
| **wry + tao** | Low-level webview + windowing crates | Yes | The building blocks Tauri itself is built on; you hand-roll the shell. More work, no benefit over Tauri. |
| **egui / iced / druid / slint** | Native UI toolkit (immediate/retained) | No | Full rewrite of the entire UI in Rust. Not a migration path. |

## What replacing Electron entails

Tauri/wry keeps the renderer, but the **shell and IPC layer must be rewritten in Rust** — this is a port, not a drop-in swap:

- **Main process → Rust backend.** `BrowserWindow` → Tauri window setup; `ipcMain.handle` → Tauri **commands** (async, serde-JSON typed; no free-form `event.returnValue` style).
- **Preload/contextBridge → replaced.** There is no preload script; command signatures and exposed `invoke` calls on the renderer side replace `window.api.*`. The renderer still needs re-wiring from `window.api.search(...)` to Tauri's `invoke('search', ...)`, and HTML/CSS stays intact.
- **Custom protocol → Tauri custom protocol** (same `spotdl` scheme concept, re-implemented in Rust).
- **Node-only logic that lives in the main process must move out of the Electron-free zone:**
  - the undici header-limit patch (Rust `reqwest` does not impose Electron's 16 KB cap, but the same large-header behavior must be validated);
  - youtubei.js (see `youtubei.js.md`) — does not run in Rust; must either run in a **Node sidecar** from the Rust backend or be separately reimplemented;
  - yt-dlp downloads — keep as a sidecar binary;
  - file cache, streamfile server — re-implement in Rust.

So "migrate Electron → Rust" ≈ rewrite the shell + IPC in Rust **while the web UI's HTML/CSS/JS survives** and the JS YouTube/YouTube logic survives as a sidecar. It does not remove JavaScript by itself.

## Tradeoffs

- **Webview vs native UI:** Tauri/wry stay webview (Windows → WebView2, which ships with Win10/11). egui/iced/druid give native rendering but at the cost of reauthoring every screen.
- **IPC model:** Electron IPC is JSON-over-`ipcRenderer.invoke`/`ipcMain.handle`; Tauri commands are typed, async, serde-serialized. Both are request/response; the mechanical re-wiring is straightforward, but every channel's contract must be redeclared in Rust.
- **Packaging:** Tauri bundles are far smaller (no bundled Chromium — uses the OS webview). Windows installers/updates differ (Tauri has an updater plugin; no drop-in `electron-updater` equivalent); you inherit WebView2 as a runtime dependency.

## Verdict

**Conditional Go.** Feasible and low-risk **only** if the goal is "less Electron, keep the web UI": Tauri v2 reuses your HTML/CSS/JS nearly as-is, and the effort is a rewrite of the shell + IPC layer plus re-homing the Node/youtubei.js logic as a sidecar. **No-Go** if the goal is "the whole app in Rust, including the UI" — that is a full egui/iced rewrite (large effort) and drops the working webUI for no functional gain. If the Electron app is stable and there is no concrete driver (size, startup, licensing), the pragmatic answer is **keep Electron**; Tauri is only worth the rewrite if a real cost is being removed.
