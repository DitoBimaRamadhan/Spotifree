// js/util/format.js — pure formatting/colour helpers.
// Prefers the native Rust implementation (wasm) from `../wasm/util_rs.js`;
// falls back to this JS implementation when the wasm cannot be loaded.

let impl = null;
try {
  const m = await import("../wasm/util_rs.js");
  await m.default({ module_or_path: new URL("../wasm/util_rs_bg.wasm", import.meta.url) });
  const wrap = fn => arg => JSON.parse(fn(JSON.stringify(arg)));
  impl = { coverStyle: wrap(m.coverStyle), initials: wrap(m.initials), fmtTime: wrap(m.fmtTime), core: wrap(m.core) };
} catch { /* native unavailable — use JS fallback */ }

function coverStyleJS(seed) {
  let a = Number(seed) || 0;
  const r = () => { a += 0x6D2B79F5; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); return (t >>> 0) / 4294967296; };
  const h1 = Math.floor(r() * 360);
  const h2 = (h1 + 40) % 360;
  return `background: linear-gradient(135deg, hsl(${h1},45%,38%), hsl(${h2},42%,26%));`;
}

function initialsJS(name) {
  return (name || "SF").split(/\s+/).map(w => w[0]).join("").slice(0, 2).toUpperCase();
}

function fmtTimeJS(sec) {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const s = Math.floor(sec % 60);
  return `${Math.floor(sec / 60)}:${s.toString().padStart(2, "0")}`;
}

function coreJS(s) {
  return String(s).toLowerCase().normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function coverStyle(seed) { return impl ? impl.coverStyle(seed) : coverStyleJS(seed); }
export function initials(name) { return impl ? impl.initials(name) : initialsJS(name); }
export function fmtTime(sec) { return impl ? impl.fmtTime(sec) : fmtTimeJS(sec); }
export function core(s) { return impl ? impl.core(s) : coreJS(s); }
