//! JS bindings for `js/util/`: generated from the signatures in `port.rs` by rust-anything.
//! Regenerate with `rust-anything refresh` after changing them.

use wasm_bindgen::prelude::*;

pub mod js;
pub mod port;
pub mod wire;

#[allow(unused_imports)]
use serde_json::Value;
pub mod utf16;

/// `coverStyle`.
fn cover_style_inner(seed: String) -> Result<String, String> {
    let seed = crate::js::from_json(&seed)?;
    let out = port::cover_style(seed)?;
    crate::js::to_json(&out)
}

#[wasm_bindgen(js_name = "coverStyle")]
pub fn cover_style(seed: String) -> Result<String, JsError> {
    cover_style_inner(seed).map_err(|e| JsError::new(&e))
}

/// `initials`.
fn initials_inner(name: String) -> Result<String, String> {
    let name = crate::js::from_json(&name)?;
    let out = port::initials(name)?;
    crate::js::to_json(&out)
}

#[wasm_bindgen(js_name = "initials")]
pub fn initials(name: String) -> Result<String, JsError> {
    initials_inner(name).map_err(|e| JsError::new(&e))
}

/// `fmtTime`.
fn fmt_time_inner(sec: String) -> Result<String, String> {
    let sec = crate::js::from_json(&sec)?;
    let out = port::fmt_time(sec)?;
    crate::js::to_json(&out)
}

#[wasm_bindgen(js_name = "fmtTime")]
pub fn fmt_time(sec: String) -> Result<String, JsError> {
    fmt_time_inner(sec).map_err(|e| JsError::new(&e))
}

/// `core`.
fn core_inner(s: String) -> Result<String, String> {
    let s = crate::js::from_json(&s)?;
    let out = port::core(s)?;
    crate::js::to_json(&out)
}

#[wasm_bindgen(js_name = "core")]
pub fn core(s: String) -> Result<String, JsError> {
    core_inner(s).map_err(|e| JsError::new(&e))
}

// ---- the binary wire ------------------------------------------------------------------------

thread_local! {
    static WIRE_IN: std::cell::RefCell<Vec<u8>> = const { std::cell::RefCell::new(Vec::new()) };
    static WIRE_OUT: std::cell::RefCell<Vec<u8>> = const { std::cell::RefCell::new(Vec::new()) };
}

/// This module's memory, where `index.cjs` reads and writes the wire buffers.
#[wasm_bindgen(js_name = "rustAnythingWireMemory")]
pub fn rust_anything_wire_memory() -> JsValue {
    wasm_bindgen::memory()
}

/// The address of an argument buffer of `len` bytes.
#[wasm_bindgen(js_name = "rustAnythingWireIn")]
pub fn rust_anything_wire_in(len: u32) -> u32 {
    WIRE_IN.with(|b| {
        let mut b = b.borrow_mut();
        b.resize(len as usize, 0);
        b.as_mut_ptr() as usize as u32
    })
}

/// The address of the last result.
#[wasm_bindgen(js_name = "rustAnythingWireOut")]
pub fn rust_anything_wire_out() -> u32 {
    WIRE_OUT.with(|b| b.borrow().as_ptr() as usize as u32)
}

/// Reads `len` argument bytes, runs `f`, and keeps its result for `rustAnythingWireOut`.
fn wire_io(len: u32, f: impl FnOnce(&mut wire::Reader, &mut wire::Writer) -> Result<(), String>) -> Result<u32, JsError> {
    let input = WIRE_IN.with(|b| std::mem::take(&mut *b.borrow_mut()));
    let mut w = wire::Writer::default();
    let result = f(&mut wire::Reader::new(&input[..(len as usize).min(input.len())]), &mut w);
    WIRE_IN.with(|b| *b.borrow_mut() = input);
    match result {
        // A result of another shape than the TS type: JS runs the call through JSON.
        Err(e) if e.starts_with(wire::MISMATCH) => return Ok(u32::MAX),
        other => other.map_err(|e| JsError::new(&e))?,
    }
    let n = w.0.len();
    WIRE_OUT.with(|b| *b.borrow_mut() = w.0);
    Ok(u32::try_from(n).unwrap_or(u32::MAX))
}

static S_COVER_STYLE_0: wire::Schema = wire::Schema::Dyn;
static S_COVER_STYLE_OUT: wire::Schema = wire::Schema::Dyn;

/// `coverStyle` over the binary wire.
#[wasm_bindgen(js_name = "coverStyleWire")]
pub fn cover_style_wire(len: u32) -> Result<u32, JsError> {
    wire_io(len, |r, w| {
        let seed: serde_json::Value = wire::read_value(r, &S_COVER_STYLE_0)?;
        let out = &port::cover_style(seed)?;
        wire::write_value(w, out, &S_COVER_STYLE_OUT)?;
        Ok(())
    })
}

static S_INITIALS_0: wire::Schema = wire::Schema::Dyn;
static S_INITIALS_OUT: wire::Schema = wire::Schema::Dyn;

/// `initials` over the binary wire.
#[wasm_bindgen(js_name = "initialsWire")]
pub fn initials_wire(len: u32) -> Result<u32, JsError> {
    wire_io(len, |r, w| {
        let name: serde_json::Value = wire::read_value(r, &S_INITIALS_0)?;
        let out = &port::initials(name)?;
        wire::write_value(w, out, &S_INITIALS_OUT)?;
        Ok(())
    })
}

static S_FMT_TIME_0: wire::Schema = wire::Schema::Dyn;
static S_FMT_TIME_OUT: wire::Schema = wire::Schema::Dyn;

/// `fmtTime` over the binary wire.
#[wasm_bindgen(js_name = "fmtTimeWire")]
pub fn fmt_time_wire(len: u32) -> Result<u32, JsError> {
    wire_io(len, |r, w| {
        let sec: serde_json::Value = wire::read_value(r, &S_FMT_TIME_0)?;
        let out = &port::fmt_time(sec)?;
        wire::write_value(w, out, &S_FMT_TIME_OUT)?;
        Ok(())
    })
}

static S_CORE_0: wire::Schema = wire::Schema::Dyn;
static S_CORE_OUT: wire::Schema = wire::Schema::Dyn;

/// `core` over the binary wire.
#[wasm_bindgen(js_name = "coreWire")]
pub fn core_wire(len: u32) -> Result<u32, JsError> {
    wire_io(len, |r, w| {
        let s: serde_json::Value = wire::read_value(r, &S_CORE_0)?;
        let out = &port::core(s)?;
        wire::write_value(w, out, &S_CORE_OUT)?;
        Ok(())
    })
}
