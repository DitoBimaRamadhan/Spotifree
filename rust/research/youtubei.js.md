# youtubei.js → Rust

## What the dependency does

`youtubei.js` (Innertube) is the YouTube Music client in `lib/ytmusic.js` (used by both the Electron desktop app and the browser web app). It wraps YouTube's **internal, unpublished** InnerTube API:

- Session bootstrap with visitor/session data (`Innertube.create({cache})`), two cached sessions in this repo (browse + player).
- **Multiple clients with fallback** — IOS, ANDROID, TV, YTMUSIC, WEB (the player path tries them in order).
- `search`, `browse` (home/explore shelves), `player`/getStreamingData, playlists, suggestions, artist/album pages, and timed lyrics (MPLYrics).
- **Protobuf decoding** for the API's binary proto payloads, done via `Platform.shim.eval` (`new Function(data.output)()` in this repo) plus the library's own decoder.
- **Streaming URL deobfuscation** — YouTube returns cipher-signed streaming URLs (`nsig`/`sig`), deciphered using an algorithm extracted from the `player.js` bytecode.

## Candidate Rust crates

**No maintained Rust crate provides a comparable client.** There are early/stale attempts (e.g. an `innertube` crate that predates current API revisions) and wrappers around the `yt-dlp` binary (not pure Rust). Nothing covers the breadth of youtubei.js. Practical alternatives are not "another crate":

- Keep `youtubei.js` and run it in a **Node sidecar** process from the Rust backend (Rust orchestrates; JS does YouTube).
- Reimplement in Rust from scratch — greenfield reverse engineering (below).

## What reimplementing in Rust entails

- **Reverse-engineer the InnerTube endpoints and request shapes** (browse/search/player). The API is undocumented; request/response schema must be captured from the JS client or network traffic.
- **Protobuf serialization/deserialization** for each client's context fields; the binary proto → JSON conversion youtubei.js performs must be replicated (or you talk JSON-shaped requests the server still accepts).
- **Session/visitor bootstrap** — visitor data, session tokens, and the API key used to init a session.
- **Multi-client fallback logic** — each client has different context/headers and different request shapes; reproducing the fallback chain.
- **Streaming URL decipher** — extract the decipher algorithm from `player.js` bytecode (the same problem yt-dlp solves; the pattern is a moving target and Google rotates it). This is the hardest, most fragile part.
- **Ongoing maintenance** — token/endpoint/key rotations and player-script changes break clients on Google's schedule. youtubei.js survives because it is actively maintained; a Rust clone becomes its own yt-dlp-style maintenance project.

## Effort / risk

- **Effort:** high. A functional subset (search + basic streaming) is weeks; full parity (all clients, playlists, suggestions, timed lyrics, decipher) is months.
- **Risk:** high. Streaming-URL decipher and API/changes are recurring breakage sources. You inherit a permanent maintenance burden with no community around it (vs. the large, active youtubei.js ecosystem).

## Verdict

**No-Go for a full reimplementation.** The value in this library is not raw speed — it is a reverse-engineered, actively-maintained protocol implementation; rewriting it in Rust trades a maintained library for a fragile, self-maintained protocol clone. Keep `youtubei.js` and have the Rust layer **host it as a Node sidecar** (or keep it in the renderer). Port only the *hot loops / utilities* around it to Rust where there is a measurable win (this repo already ported match/stats/util to Rust under `rust/`). Do not treat an existing JS client as the migration target.
