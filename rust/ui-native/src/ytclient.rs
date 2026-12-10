// ytclient.rs — client Rust utk sidecar Node (lib/sidecar.js).
// JSON-lines RPC: id, method, params -> result. Spawn `node`, tulis req,
// baca resp per id di thread latar. Semua panggilan blocking (std channel).
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::process::{Child, ChildStdin, ChildStdout, Command};
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use crate::data::Track;

const SIDECAR: &str = "ytmusic-desktop/lib/sidecar.js";

pub struct YtClient {
    child: Child,
    stdin: ChildStdin,
    pending: Arc<Mutex<HashMap<u64, mpsc::Sender<serde_json::Value>>>>,
    next_id: Mutex<u64>,
}

impl YtClient {
    pub fn spawn(repo_root: &str) -> Option<Self> {
        let script = format!("{repo_root}/{SIDECAR}");
        let mut child = Command::new("node")
            .arg(&script)
            .current_dir(repo_root)
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::inherit())
            .spawn()
            .ok()?;
        let stdin = child.stdin.take()?;
        let stdout: ChildStdout = child.stdout.take()?;
        let pending: Arc<Mutex<HashMap<u64, mpsc::Sender<serde_json::Value>>>> =
            Arc::new(Mutex::new(HashMap::new()));
        {
            let pending = pending.clone();
            std::thread::spawn(move || {
                for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                    let Ok(v) = serde_json::from_str::<serde_json::Value>(&line) else {
                        continue;
                    };
                    let Some(id) = v.get("id").and_then(|x| x.as_u64()) else {
                        continue;
                    };
                    if let Some(tx) = pending.lock().ok().and_then(|mut m| m.remove(&id)) {
                        let _ = tx.send(v);
                    }
                }
            });
        }
        Some(Self {
            child,
            stdin,
            pending,
            next_id: Mutex::new(1),
        })
    }

    fn call(
        &mut self,
        method: &str,
        params: serde_json::Value,
    ) -> Result<serde_json::Value, String> {
        let id = {
            let mut g = self.next_id.lock().map_err(|e| e.to_string())?;
            let id = *g;
            *g += 1;
            id
        };
        let (tx, rx) = mpsc::channel();
        self.pending
            .lock()
            .map_err(|e| e.to_string())?
            .insert(id, tx);
        let msg = serde_json::json!({ "id": id, "method": method, "params": params });
        let mut line = msg.to_string();
        line.push('\n');
        self.stdin
            .write_all(line.as_bytes())
            .map_err(|e| format!("stdin: {e}"))?;
        self.stdin.flush().map_err(|e| format!("flush: {e}"))?;
        let resp = rx
            .recv_timeout(Duration::from_secs(45))
            .map_err(|_| format!("timeout: {method}"))?;
        if resp["ok"].as_bool().unwrap_or(false) {
            Ok(resp["result"].clone())
        } else {
            Err(resp["error"].as_str().unwrap_or("error").to_string())
        }
    }

    pub fn search_music(&mut self, q: &str, kind: &str) -> Result<Vec<Track>, String> {
        let r = self.call("searchMusic", serde_json::json!([q, kind]))?;
        let songs = r["songs"].as_array().cloned().unwrap_or_default();
        Ok(songs.iter().filter_map(song_to_track).collect())
    }

    /// Ambil URL stream audio utk videoId (getAudio). Kembalikan url atau None.
    pub fn resolve_audio(&mut self, video_id: &str) -> Result<Option<String>, String> {
        let r = self.call("getAudio", serde_json::json!([video_id]))?;
        Ok(r.get("url").and_then(|u| u.as_str()).map(String::from))
    }

    pub fn lyrics(&mut self, video_id: &str) -> Result<serde_json::Value, String> {
        self.call("getYTLyrics", serde_json::json!([video_id]))
    }

    /// Shelf beranda (Rilisan Baru, kategori) — daftar shelf berisi lagu.
    pub fn home_shelves(&mut self) -> Result<Vec<(String, Vec<Track>)>, String> {
        let r = self.call("getHomeShelves", serde_json::json!([]))?;
        Ok(shelves_to_tracks(&r))
    }

    /// Shelf eksplorasi (genre).
    pub fn explore_shelves(&mut self) -> Result<Vec<(String, Vec<Track>)>, String> {
        let r = self.call("getExploreShelves", serde_json::json!([]))?;
        Ok(shelves_to_tracks(&r))
    }

    /// Radio dari videoId sebagai seed — kandidat berikutnya (up-next).
    pub fn up_next(&mut self, video_id: &str) -> Result<Vec<Track>, String> {
        let r = self.call("getUpNext", serde_json::json!([video_id]))?;
        let arr = r.as_array().cloned().unwrap_or_default();
        Ok(arr.iter().filter_map(song_to_track).collect())
    }
}

impl Drop for YtClient {
    fn drop(&mut self) {
        let _ = self.child.kill();
    }
}

/// Map shelf (title + cards) → (title, tracks).
fn shelves_to_tracks(v: &serde_json::Value) -> Vec<(String, Vec<Track>)> {
    let arr = v.as_array().cloned().unwrap_or_default();
    arr.iter()
        .filter_map(|s| {
            let title = s["title"].as_str().unwrap_or("").to_string();
            let cards = s["cards"].as_array().cloned().unwrap_or_default();
            let tracks: Vec<Track> = cards
                .iter()
                .filter(|c| {
                    matches!(
                        c["kind"].as_str(),
                        Some("song") | Some("video") | Some("playlist") | Some("album")
                    )
                })
                .filter_map(song_to_track)
                .collect();
            if tracks.is_empty() {
                None
            } else {
                Some((title, tracks))
            }
        })
        .collect()
}

fn song_to_track(s: &serde_json::Value) -> Option<Track> {
    let id = s.get("id").and_then(|x| x.as_str())?.to_string();
    let title = s
        .get("title")
        .and_then(|x| x.as_str())
        .unwrap_or("(untitled)")
        .to_string();
    let artist = s
        .get("artist")
        .and_then(|x| x.as_str())
        .or_else(|| s.get("subtitle").and_then(|x| x.as_str()))
        .unwrap_or("")
        .to_string();
    let dur = s.get("duration").and_then(|x| x.as_u64()).unwrap_or(0);
    let cover = s
        .get("thumb")
        .and_then(|x| x.as_str())
        .unwrap_or("")
        .to_string();
    Some(Track {
        id,
        title,
        artist,
        dur,
        seed: 1,
        cover,
        src: String::new(), // diisi resolve_audio saat diputar
        provider: "YouTube".into(),
    })
}
