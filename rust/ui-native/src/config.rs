// config.rs — persistensi sesi (volume/shuffle/repeat/riwayat) ke file JSON.
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

#[derive(Serialize, Deserialize, Default)]
pub struct Config {
    pub volume: f32,
    pub shuffle: bool,
    pub repeat: u8, // 0=Off 1=All 2=One
    pub history: Vec<serde_json::Value>,
    pub playlists: Vec<Playlist>,
}

/// Playlist pengguna (persist via config file).
#[derive(Clone, Serialize, Deserialize)]
pub struct Playlist {
    pub name: String,
    pub tracks: Vec<crate::data::Track>,
}

pub fn path() -> PathBuf {
    std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("."))
        .join("Spotifree")
        .join("config.json")
}

pub fn load() -> Config {
    let p = path();
    std::fs::read_to_string(p)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

pub fn save(c: &Config) {
    if let Some(dir) = path().parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    if let Ok(s) = serde_json::to_string_pretty(c) {
        let _ = std::fs::write(path(), s);
    }
}
