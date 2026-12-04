//! The Rust port of `ytmusic-desktop/match/`.

#![forbid(unsafe_code)]

use regex::Regex;
use serde_json::Value;
use std::sync::OnceLock;
use unicode_normalization::UnicodeNormalization;

const VERSION_WORDS: [&str; 12] = [
    "remix",
    "live",
    "acoustic",
    "instrumental",
    "karaoke",
    "cover",
    "sped up",
    "slowed",
    "lofi",
    "lo-fi",
    "nightcore",
    "remaster",
];

fn re(p: &str) -> &'static Regex {
    static RS: OnceLock<[Regex; 2]> = OnceLock::new();
    let rs = RS.get_or_init(|| {
        [
            // INFALLIBLE: fixed literal.
            Regex::new(r"\s*[(\[].*?[)\]]").expect("paren"),
            // INFALLIBLE: fixed literal.
            Regex::new(r"\s+-\s+.*$").expect("dash"),
        ]
    });
    if p.starts_with("\\s*[") { &rs[0] } else { &rs[1] }
}

fn norm(s: &str) -> String {
    s.to_lowercase()
        .nfd()
        .filter(|c| !(0x0300..=0x036f).contains(&(*c as u32)))
        .map(|c| match c {
            'đ' => 'd',
            c if c.is_ascii_alphanumeric() => c,
            _ => ' ',
        })
        .collect::<String>()
        .split(' ')
        .filter(|w| !w.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
}

fn core(s: &str) -> String {
    norm(&re(r"\s+-\s+.*$").replace(&re(r"\s*[(\[].*?[)\]]").replace_all(s, " "), ""))
}

fn overlap(a: &str, b: &str) -> f64 {
    let a: std::collections::HashSet<String> = a.split(' ').filter(|w| !w.is_empty()).map(String::from).collect();
    let b: std::collections::HashSet<String> = b.split(' ').filter(|w| !w.is_empty()).map(String::from).collect();
    if a.is_empty() || b.is_empty() {
        return 0.0;
    }
    a.iter().filter(|w| b.contains(*w)).count() as f64 / a.len().max(b.len()) as f64
}

fn version_of(s: &str) -> String {
    let ns = norm(s);
    let mut v: Vec<&str> = VERSION_WORDS.iter().copied().filter(|w| ns.contains(w)).collect();
    v.sort_unstable();
    v.join(",")
}

fn to_number(v: &Value) -> f64 {
    match v {
        Value::Number(n) => n.as_f64().unwrap_or(f64::NAN),
        Value::Bool(b) => {
            if *b {
                1.0
            } else {
                0.0
            }
        }
        Value::String(s) => {
            let t = s.trim();
            if t.is_empty() {
                return 0.0;
            }
            if let Ok(f) = t.parse::<f64>() {
                return f;
            }
            if let Some(hex) = t.strip_prefix("0x").or_else(|| t.strip_prefix("0X"))
                && let Ok(u) = u64::from_str_radix(hex, 16)
            {
                return u as f64;
            }
            f64::NAN
        }
        _ => f64::NAN,
    }
}

fn truthy(v: Option<&Value>) -> bool {
    match v {
        None | Some(Value::Null) => false,
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_f64().map(|f| f != 0.0 && !f.is_nan()).unwrap_or(false),
        Some(Value::String(s)) => !s.is_empty(),
        Some(_) => true,
    }
}

pub fn score(want: Value, got: Value) -> Result<Value, String> {
    let wt = want.get("title").and_then(Value::as_str).ok_or("TypeError: cannot read properties of undefined (reading 'title')")?;
    let wa = want
        .get("artists")
        .and_then(Value::as_array)
        .ok_or("TypeError: cannot read properties of undefined (reading 'artists')")?;
    let gt = got.get("title").and_then(Value::as_str).ok_or("TypeError: cannot read properties of undefined (reading 'title')")?;
    let ga = got.get("artist").and_then(Value::as_str).ok_or("TypeError: cannot read properties of undefined (reading 'artist')")?;

    let (wc, gc) = (core(wt), core(gt));
    let title = if wc == gc { 1.0 } else { overlap(&wc, &gc) };

    let gan = norm(ga);
    let mut artists: Vec<String> = Vec::with_capacity(wa.len());
    for a in wa {
        artists.push(norm(a.as_str().ok_or("TypeError: artists element is not a string")?));
    }
    let artist = if artists.is_empty() {
        0.5
    } else if artists.iter().any(|n| !n.is_empty() && gan.contains(n.as_str())) {
        1.0
    } else {
        0.0
    };

    let length = if truthy(want.get("duration")) && truthy(got.get("duration")) {
        let d = (want.get("duration").map(to_number).unwrap_or(f64::NAN) - got.get("duration").map(to_number).unwrap_or(f64::NAN)).abs();
        if d <= 3.0 {
            1.0
        } else if d <= 10.0 {
            0.7
        } else if d <= 30.0 {
            0.3
        } else {
            0.0
        }
    } else {
        0.5
    };

    let version = if version_of(wt) == version_of(gt) { 0.0 } else { -0.25 };
    Ok(serde_json::json!(title * 0.5 + artist * 0.3 + length * 0.2 + version))
}
