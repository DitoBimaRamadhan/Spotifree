//! The Rust port of `js/stats/`.

#![forbid(unsafe_code)]

use indexmap::IndexMap;
use serde_json::Value;

/// JS `for (const e of x)`: arrays iterate elements, strings iterate chars; else TypeError.
fn iter_items(v: &Value) -> Result<Vec<Value>, String> {
    match v {
        Value::Array(a) => Ok(a.clone()),
        Value::String(s) => Ok(s.chars().map(|c| Value::String(c.to_string())).collect()),
        _ => Err("TypeError: value is not iterable".into()),
    }
}

/// `new Date(year, 0, 1).getTime()`; NaN when year cannot coerce to a number.
fn jan1_ms(year: &Value) -> f64 {
    let y = match year {
        Value::Number(n) => n.as_f64().unwrap_or(f64::NAN),
        Value::String(s) => s.trim().parse::<f64>().unwrap_or(f64::NAN),
        _ => f64::NAN,
    };
    if !y.is_finite() {
        return f64::NAN;
    }
    let y = y.trunc() as i64;
    let yy = y - (if y > 0 { 1 } else { 0 });
    let days = 365 * yy + yy / 4 - yy / 100 + yy / 400 - 719468;
    (days * 86_400_000) as f64
}

/// Port of `tally` (`js/stats/tally.js:4`).
pub fn tally(list: Value) -> Result<Value, String> {
    let items = iter_items(&list)?;
    let mut artists: IndexMap<String, i64> = IndexMap::new();
    let mut tracks: IndexMap<String, i64> = IndexMap::new();
    let mut seconds: f64 = 0.0;
    for e in &items {
        let sec = e.get("seconds").and_then(Value::as_f64).unwrap_or(0.0);
        seconds += if sec.is_nan() { 0.0 } else { sec };
        if let Some(art) = e.get("artist").and_then(Value::as_str)
            && !art.is_empty()
        {
            *artists.entry(art.to_string()).or_insert(0) += 1;
        }
        if let Some(title) = e.get("title").and_then(Value::as_str)
            && !title.is_empty()
        {
            let art = e.get("artist").and_then(Value::as_str).unwrap_or("");
            let k = format!("{title}\u{0}{art}");
            *tracks.entry(k).or_insert(0) += 1;
        }
    }
    let mut top_artists: Vec<Value> = artists.iter().map(|(name, plays)| serde_json::json!({ "name": name, "plays": plays })).collect();
    top_artists.sort_by(|a, b| b["plays"].as_i64().unwrap_or(0).cmp(&a["plays"].as_i64().unwrap_or(0)));
    top_artists.truncate(8);

    let mut top_tracks: Vec<Value> = tracks
        .iter()
        .map(|(k, plays)| {
            let i = k.find('\u{0}').unwrap_or(0);
            serde_json::json!({
                "title": &k[..i],
                "artist": &k[i + 1..],
                "plays": plays,
            })
        })
        .collect();
    top_tracks.sort_by(|a, b| b["plays"].as_i64().unwrap_or(0).cmp(&a["plays"].as_i64().unwrap_or(0)));
    top_tracks.truncate(10);

    Ok(serde_json::json!({
        "seconds": seconds,
        "plays": items.len(),
        "topArtists": top_artists,
        "topTracks": top_tracks,
    }))
}

/// Port of `topTrackIds` (`js/stats/tally.js:27`).
pub fn top_track_ids(log: Value, n: Value) -> Result<Value, String> {
    let items = log.as_array().ok_or("TypeError: log.filter is not a function")?;
    let n = n.as_i64().unwrap_or(0) as usize;
    let mut filtered: Vec<&Value> = items.iter().filter(|e| e.get("seconds").and_then(Value::as_f64).unwrap_or(0.0) > 0.0).collect();
    filtered.sort_by(|a, b| {
        b.get("seconds")
            .and_then(Value::as_f64)
            .unwrap_or(0.0)
            .partial_cmp(&a.get("seconds").and_then(Value::as_f64).unwrap_or(0.0))
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    let ids: Vec<Value> = filtered.into_iter().take(n).map(|e| e.get("id").cloned().unwrap_or(Value::Null)).collect();
    Ok(serde_json::json!(ids))
}

/// Port of `recentTracks` (`js/stats/tally.js:34`).
pub fn recent_tracks(log: Value, n: Value) -> Result<Value, String> {
    let items = iter_items(&log)?;
    let n = n.as_i64().unwrap_or(0) as usize;
    let mut seen = std::collections::HashSet::new();
    let mut out: Vec<Value> = Vec::new();
    for e in items.into_iter().rev() {
        let id = e.get("id").cloned().unwrap_or(Value::Null);
        if !seen.insert(id.clone()) {
            continue;
        }
        out.push(e);
        if out.len() >= n {
            break;
        }
    }
    Ok(serde_json::json!(out))
}

/// Port of `wrappedData` (`js/stats/tally.js:46`).
pub fn wrapped_data(log: Value, year: Value) -> Result<Value, String> {
    let items = log.as_array().ok_or("TypeError: log.filter is not a function")?;
    let cut = jan1_ms(&year);
    let log_y: Vec<Value> = items.iter().filter(|e| matches!(e.get("start").and_then(Value::as_f64), Some(s) if s >= cut)).cloned().collect();
    let t = tally(serde_json::json!(log_y))?;
    let plays = t["plays"].as_i64().unwrap_or(0);
    let seconds = t["seconds"].as_f64().unwrap_or(0.0);
    let sec_per_play = if plays > 0 { (seconds / plays as f64).round() as i64 } else { 0 };
    let mut obj = t.as_object().cloned().unwrap_or_default();
    obj.insert("secPerPlay".into(), serde_json::json!(sec_per_play));
    obj.insert("year".into(), year);
    obj.insert("total".into(), serde_json::json!(log_y.len()));
    Ok(serde_json::Value::Object(obj))
}
