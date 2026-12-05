// Data & katalog — port dari js/data.js
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Track {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub dur: u64,
    pub seed: u64,
    pub cover: String,
    pub src: String,
    #[serde(default)]
    pub provider: String,
}

pub const LOCAL_CATALOG: &[(&str, &str, &str, u64, u64)] = &[
    ("l1", "Golden Hour", "Aurora Waves", 28, 11),
    ("l2", "Midnight Drive", "Neon Harbor", 30, 23),
    ("l3", "Paper Planes", "Soft Static", 26, 37),
    ("l4", "Low Tide", "Marina & The Buoys", 32, 41),
    ("l5", "Crystal Lake", "Pine & Petal", 29, 47),
    ("l6", "Signal", "Mono District", 24, 53),
    ("l7", "Slow Bloom", "Aurora Waves", 31, 61),
    ("l8", "Night Bus", "Soft Static", 27, 67),
    ("l9", "Alpine", "Pine & Petal", 33, 71),
    ("l10", "Electric Rain", "Neon Harbor", 25, 79),
];

pub fn local_tracks() -> Vec<Track> {
    LOCAL_CATALOG
        .iter()
        .map(|(id, title, artist, dur, seed)| Track {
            id: id.to_string(),
            title: title.to_string(),
            artist: artist.to_string(),
            dur: *dur,
            seed: *seed,
            cover: String::new(),
            src: String::new(),
            provider: "lokal".into(),
        })
        .collect()
}

#[derive(Deserialize)]
struct JamendoResponse {
    results: Vec<JamendoTrack>,
}

#[derive(Deserialize)]
struct JamendoTrack {
    id: String,
    name: String,
    artist_name: String,
    audio: String,
    duration: String,
    album_image: Option<String>,
    image: Option<String>,
}

#[derive(Deserialize)]
struct ITunesResponse {
    results: Vec<ITunesTrack>,
}

#[derive(Deserialize)]
struct ITunesTrack {
    track_id: u64,
    track_name: String,
    artist_name: String,
    preview_url: Option<String>,
    track_time_millis: Option<u64>,
    artwork_url100: Option<String>,
}

pub fn fetch_jamendo(query: &str) -> Vec<Track> {
    let url = format!(
        "https://api.jamendo.com/v3.0/tracks/?client_id=581c706d&format=json&limit=24&order=popularity_total&search={}",
        query
    );
    match reqwest::blocking::get(&url).and_then(|r| r.json::<JamendoResponse>()) {
        Ok(data) => data
            .results
            .into_iter()
            .map(|t| Track {
                id: format!("j_{}", t.id),
                title: t.name,
                artist: t.artist_name,
                dur: t.duration.parse().unwrap_or(0),
                seed: t.id.parse().unwrap_or(1),
                cover: t.album_image.or(t.image).unwrap_or_default(),
                src: t.audio,
                provider: "Jamendo".into(),
            })
            .collect(),
        Err(_) => Vec::new(),
    }
}

pub fn fetch_itunes(query: &str) -> Vec<Track> {
    let url = format!(
        "https://itunes.apple.com/search?media=music&term={}&limit=24",
        query
    );
    match reqwest::blocking::get(&url).and_then(|r| r.json::<ITunesResponse>()) {
        Ok(data) => data
            .results
            .into_iter()
            .filter(|t| t.preview_url.is_some())
            .map(|t| Track {
                id: format!("it_{}", t.track_id),
                title: t.track_name,
                artist: t.artist_name,
                dur: t
                    .track_time_millis
                    .map(|m| (m / 1000).min(30))
                    .unwrap_or(30),
                seed: t.track_id,
                cover: t
                    .artwork_url100
                    .map(|u| u.replace("100x100", "300x300"))
                    .unwrap_or_default(),
                src: t.preview_url.unwrap_or_default(),
                provider: "iTunes".into(),
            })
            .collect(),
        Err(_) => Vec::new(),
    }
}

pub fn fetch_music(query: &str) -> Vec<Track> {
    let it = fetch_itunes(query);
    let jam = fetch_jamendo(query);
    if it.is_empty() && jam.is_empty() {
        local_tracks()
    } else {
        [it, jam].concat()
    }
}
