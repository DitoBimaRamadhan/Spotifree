//! JS bindings for `js/stats/`: generated from the signatures in `port.rs` by rust-anything.
//! Regenerate with `rust-anything refresh` after changing them.

use wasm_bindgen::prelude::*;

pub mod js;
pub mod port;
pub mod wire;

#[allow(unused_imports)]
use serde_json::Value;
pub mod utf16;

/// `tally`.
fn tally_inner(list: String) -> Result<String, String> {
    let list = crate::js::from_json(&list)?;
    let out = port::tally(list)?;
    crate::js::to_json(&out)
}

#[wasm_bindgen(js_name = "tally")]
pub fn tally(list: String) -> Result<String, JsError> {
    tally_inner(list).map_err(|e| JsError::new(&e))
}

/// `topTrackIds`.
fn top_track_ids_inner(log: String, n: String) -> Result<String, String> {
    let log = crate::js::from_json(&log)?;
    let n = crate::js::from_json(&n)?;
    let out = port::top_track_ids(log, n)?;
    crate::js::to_json(&out)
}

#[wasm_bindgen(js_name = "topTrackIds")]
pub fn top_track_ids(log: String, n: String) -> Result<String, JsError> {
    top_track_ids_inner(log, n).map_err(|e| JsError::new(&e))
}

/// `recentTracks`.
fn recent_tracks_inner(log: String, n: String) -> Result<String, String> {
    let log = crate::js::from_json(&log)?;
    let n = crate::js::from_json(&n)?;
    let out = port::recent_tracks(log, n)?;
    crate::js::to_json(&out)
}

#[wasm_bindgen(js_name = "recentTracks")]
pub fn recent_tracks(log: String, n: String) -> Result<String, JsError> {
    recent_tracks_inner(log, n).map_err(|e| JsError::new(&e))
}

/// `wrappedData`.
fn wrapped_data_inner(log: String, year: String) -> Result<String, String> {
    let log = crate::js::from_json(&log)?;
    let year = crate::js::from_json(&year)?;
    let out = port::wrapped_data(log, year)?;
    crate::js::to_json(&out)
}

#[wasm_bindgen(js_name = "wrappedData")]
pub fn wrapped_data(log: String, year: String) -> Result<String, JsError> {
    wrapped_data_inner(log, year).map_err(|e| JsError::new(&e))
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

static S_TALLY_0: wire::Schema = wire::Schema::Dyn;
static S_TALLY_OUT: wire::Schema = wire::Schema::Dyn;

/// `tally` over the binary wire.
#[wasm_bindgen(js_name = "tallyWire")]
pub fn tally_wire(len: u32) -> Result<u32, JsError> {
    wire_io(len, |r, w| {
        let list: serde_json::Value = wire::read_value(r, &S_TALLY_0)?;
        let out = &port::tally(list)?;
        wire::write_value(w, out, &S_TALLY_OUT)?;
        Ok(())
    })
}

static S_TOP_TRACK_IDS_0: wire::Schema = wire::Schema::Dyn;
static S_TOP_TRACK_IDS_1: wire::Schema = wire::Schema::Dyn;
static S_TOP_TRACK_IDS_OUT: wire::Schema = wire::Schema::Dyn;

/// `topTrackIds` over the binary wire.
#[wasm_bindgen(js_name = "topTrackIdsWire")]
pub fn top_track_ids_wire(len: u32) -> Result<u32, JsError> {
    wire_io(len, |r, w| {
        let log: serde_json::Value = wire::read_value(r, &S_TOP_TRACK_IDS_0)?;
        let n: serde_json::Value = wire::read_value(r, &S_TOP_TRACK_IDS_1)?;
        let out = &port::top_track_ids(log, n)?;
        wire::write_value(w, out, &S_TOP_TRACK_IDS_OUT)?;
        Ok(())
    })
}

static S_RECENT_TRACKS_0: wire::Schema = wire::Schema::Dyn;
static S_RECENT_TRACKS_1: wire::Schema = wire::Schema::Dyn;
static S_RECENT_TRACKS_OUT: wire::Schema = wire::Schema::Dyn;

/// `recentTracks` over the binary wire.
#[wasm_bindgen(js_name = "recentTracksWire")]
pub fn recent_tracks_wire(len: u32) -> Result<u32, JsError> {
    wire_io(len, |r, w| {
        let log: serde_json::Value = wire::read_value(r, &S_RECENT_TRACKS_0)?;
        let n: serde_json::Value = wire::read_value(r, &S_RECENT_TRACKS_1)?;
        let out = &port::recent_tracks(log, n)?;
        wire::write_value(w, out, &S_RECENT_TRACKS_OUT)?;
        Ok(())
    })
}

static S_WRAPPED_DATA_0: wire::Schema = wire::Schema::Dyn;
static S_WRAPPED_DATA_1: wire::Schema = wire::Schema::Dyn;
static S_WRAPPED_DATA_OUT: wire::Schema = wire::Schema::Dyn;

/// `wrappedData` over the binary wire.
#[wasm_bindgen(js_name = "wrappedDataWire")]
pub fn wrapped_data_wire(len: u32) -> Result<u32, JsError> {
    wire_io(len, |r, w| {
        let log: serde_json::Value = wire::read_value(r, &S_WRAPPED_DATA_0)?;
        let year: serde_json::Value = wire::read_value(r, &S_WRAPPED_DATA_1)?;
        let out = &port::wrapped_data(log, year)?;
        wire::write_value(w, out, &S_WRAPPED_DATA_OUT)?;
        Ok(())
    })
}
