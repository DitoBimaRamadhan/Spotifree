//! The Rust port of `js/util/`.

#![forbid(unsafe_code)]

use serde_json::Value;
use unicode_normalization::UnicodeNormalization;

fn to_uint32(x: f64) -> u32 {
    if x.is_nan() || x.is_infinite() {
        return 0;
    }
    let m = x.rem_euclid(4294967296.0);
    (m.trunc() as i64 & 0xFFFF_FFFF) as u32
}

fn js_string(v: &Value) -> String {
    match v {
        Value::Null => "null".into(),
        Value::Bool(true) => "true".into(),
        Value::Bool(false) => "false".into(),
        Value::Number(n) => serde_json::to_string(n).unwrap_or_default(),
        Value::String(s) => s.clone(),
        Value::Array(a) => a.iter().map(js_string).collect::<Vec<_>>().join(","),
        Value::Object(_) => "[object Object]".into(),
    }
}

pub fn cover_style(seed: Value) -> Result<Value, String> {
    let mut a = match seed {
        Value::Number(n) => n.as_f64().map(to_uint32).unwrap_or(0),
        Value::Bool(true) => 1,
        Value::String(s) => s.parse::<f64>().map(to_uint32).unwrap_or(0),
        _ => 0,
    };
    let mut r = || {
        a = a.wrapping_add(0x6D2B79F5);
        let t = a;
        let p = ((t ^ (t >> 15)) as i32 as i64 * (t | 1) as i32 as i64) & 0xFFFF_FFFF;
        (p as u32) as f64 / 4294967296.0
    };
    let h1 = (r() * 360.0).floor() as i64;
    let h2 = (h1 + 40) % 360;
    Ok(serde_json::json!(format!("background: linear-gradient(135deg, hsl({h1},45%,38%), hsl({h2},42%,26%));")))
}

pub fn initials(name: Value) -> Result<Value, String> {
    let base = match &name {
        Value::Null | Value::Bool(false) => "SF".to_string(),
        Value::Number(n) if n.as_i64() == Some(0) || n.as_f64().map(|f| f.is_nan()).unwrap_or(false) => "SF".to_string(),
        Value::String(s) => {
            if s.is_empty() {
                "SF".to_string()
            } else {
                s.clone()
            }
        }
        _ => return Err("TypeError: (name || \"SF\").split is not a function".into()),
    };
    let mut out: String = base.split_whitespace().filter_map(|w| w.chars().next()).take(2).collect();
    out.make_ascii_uppercase();
    Ok(serde_json::json!(out))
}

pub fn fmt_time(sec: Value) -> Result<Value, String> {
    match sec {
        Value::Number(n) => match n.as_f64() {
            Some(x) if x.is_finite() && x >= 0.0 => {
                let s = (x % 60.0).floor() as i64;
                let m = (x / 60.0).floor() as i64;
                Ok(serde_json::json!(format!("{m}:{s:02}")))
            }
            _ => Ok(serde_json::json!("0:00")),
        },
        _ => Ok(serde_json::json!("0:00")),
    }
}

pub fn core(s: Value) -> Result<Value, String> {
    let mut out = String::new();
    let mut prev_space = false;
    for c in js_string(&s).to_lowercase().nfd() {
        let cp = c as u32;
        if (0x0300..=0x036f).contains(&cp) {
            continue;
        }
        let c = if c == 'đ' { 'd' } else { c };
        if c.is_ascii_alphanumeric() {
            out.push(c);
            prev_space = false;
        } else if c.is_whitespace() {
            if !prev_space {
                out.push(' ');
            }
            prev_space = true;
        } else if !prev_space {
            out.push(' ');
            prev_space = true;
        }
    }
    Ok(serde_json::json!(out.trim()))
}
