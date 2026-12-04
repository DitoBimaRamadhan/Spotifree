// Spotifree Tauri (v2) backend.
// Shell + commands in Rust; all YouTube/audio/download logic hosted in a Node
// sidecar (sidecar.cjs) exposed over JSON-RPC over stdio.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use tauri::{Manager, State};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::Command as TokioCommand;
use tokio::sync::{oneshot, Mutex};

struct SidecarInner {
    tx: Mutex<tokio::process::ChildStdin>,
    pending: Mutex<HashMap<u64, oneshot::Sender<Result<Value, String>>>>,
    next_id: AtomicU64,
}

#[derive(Clone)]
struct Sidecar {
    inner: Arc<SidecarInner>,
}

impl Sidecar {
    async fn spawn(node: &str, script: &str, userdata: &str) -> Result<Self, String> {
        let mut child = TokioCommand::new(node)
            .arg(script)
            .arg("--userdata")
            .arg(userdata)
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .spawn()
            .map_err(|e| format!("spawn sidecar: {e}"))?;
        let stdin = child.stdin.take().ok_or("sidecar stdin unavailable")?;
        let stdout = child.stdout.take().ok_or("sidecar stdout unavailable")?;
        let stderr = child.stderr.take();

        // forward sidecar stderr to Rust stderr for diagnostics
        tokio::spawn(async move {
            if let Some(mut se) = stderr {
                let mut r = BufReader::new(&mut se);
                let mut line = String::new();
                while r.read_line(&mut line).await.is_ok() && !line.is_empty() {
                    eprintln!("[sidecar] {}", line.trim());
                    line.clear();
                }
            }
        });

        let sc = Sidecar {
            inner: Arc::new(SidecarInner {
                tx: Mutex::new(stdin),
                pending: Mutex::new(HashMap::new()),
                next_id: AtomicU64::new(1),
            }),
        };

        let sc2 = sc.clone();
        tokio::spawn(async move {
            let mut reader = BufReader::new(stdout);
            let mut line = String::new();
            while reader.read_line(&mut line).await.is_ok() {
                if line.trim().is_empty() {
                    line.clear();
                    continue;
                }
                if let Ok(v) = serde_json::from_str::<Value>(&line) {
                    if let Some(id) = v.get("id").and_then(Value::as_u64) {
                        let res = if let Some(err) = v.get("error").and_then(Value::as_str) {
                            Err(err.to_string())
                        } else {
                            Ok(v.get("result").cloned().unwrap_or(Value::Null))
                        };
                        if let Some(sender) = sc2.inner.pending.lock().await.remove(&id) {
                            let _ = sender.send(res);
                        }
                    }
                }
                line.clear();
            }
        });

        Ok(sc)
    }

    async fn call(&self, method: &str, params: Vec<Value>) -> Result<Value, String> {
        let id = self.inner.next_id.fetch_add(1, Ordering::SeqCst);
        let (tx, rx) = oneshot::channel();
        self.inner.pending.lock().await.insert(id, tx);
        let msg = json!({ "id": id, "method": method, "params": params });
        let mut line = serde_json::to_string(&msg).map_err(|e| e.to_string())?;
        line.push('\n');
        {
            let mut stdin = self.inner.tx.lock().await;
            stdin.write_all(line.as_bytes()).await.map_err(|e| e.to_string())?;
            stdin.flush().await.map_err(|e| e.to_string())?;
        }
        rx.await.map_err(|_| "sidecar: no response".to_string())?
    }
}

#[tauri::command]
async fn suggest(sc: State<'_, Sidecar>, input: String) -> Result<Value, String> {
    sc.call("suggest", vec![json!(input)]).await
}

#[tauri::command]
async fn search(sc: State<'_, Sidecar>, q: String, kind: Option<String>) -> Result<Value, String> {
    sc.call("search", vec![json!(q), json!(kind)]).await
}

#[tauri::command]
async fn home(sc: State<'_, Sidecar>) -> Result<Value, String> {
    sc.call("home", vec![]).await
}

#[tauri::command]
async fn explore(sc: State<'_, Sidecar>) -> Result<Value, String> {
    sc.call("explore", vec![]).await
}

#[tauri::command]
async fn stream(sc: State<'_, Sidecar>, videoId: String, opts: Option<Value>) -> Result<Value, String> {
    sc.call("stream", vec![json!(videoId), json!(opts)]).await
}

#[tauri::command]
async fn upnext(sc: State<'_, Sidecar>, videoId: String) -> Result<Value, String> {
    sc.call("upnext", vec![json!(videoId)]).await
}

#[tauri::command]
async fn album(sc: State<'_, Sidecar>, id: String) -> Result<Value, String> {
    sc.call("album", vec![json!(id)]).await
}

#[tauri::command]
async fn playlist(sc: State<'_, Sidecar>, id: String) -> Result<Value, String> {
    sc.call("playlist", vec![json!(id)]).await
}

#[tauri::command]
async fn artist(sc: State<'_, Sidecar>, id: String) -> Result<Value, String> {
    sc.call("artist", vec![json!(id)]).await
}

#[tauri::command]
async fn lyrics(sc: State<'_, Sidecar>, videoId: String) -> Result<Value, String> {
    sc.call("lyrics", vec![json!(videoId)]).await
}

#[tauri::command]
async fn import_playlist(sc: State<'_, Sidecar>, text: String) -> Result<Value, String> {
    sc.call("importPlaylist", vec![json!(text)]).await
}

#[tauri::command]
async fn download(sc: State<'_, Sidecar>, song: Value) -> Result<Value, String> {
    sc.call("download", vec![song]).await
}

#[tauri::command]
async fn downloads(sc: State<'_, Sidecar>) -> Result<Value, String> {
    sc.call("downloads", vec![]).await
}

#[tauri::command]
async fn versions(sc: State<'_, Sidecar>) -> Result<Value, String> {
    sc.call("versions", vec![]).await
}

#[tauri::command]
async fn offline(sc: State<'_, Sidecar>) -> Result<Value, String> {
    sc.call("offline", vec![]).await
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let node = std::env::var("SPOTIFREE_NODE").unwrap_or_else(|_| "node".into());
            let script = {
                let manifest = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"));
                let dev = manifest.join("sidecar.cjs");
                if dev.exists() {
                    dev
                } else {
                    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
                    exe.parent().ok_or("no exe dir")?.join("sidecar.cjs")
                }
            };
            let data_dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
            std::fs::create_dir_all(&data_dir).map_err(|e| e.to_string())?;
            let userdata = data_dir.to_string_lossy().to_string();
            let script = script.to_string_lossy().to_string();
            let sc = tauri::async_runtime::block_on(Sidecar::spawn(&node, &script, &userdata))?;
            app.manage(sc);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            suggest, search, home, explore, stream, upnext, album, playlist, artist,
            lyrics, import_playlist, download, downloads, versions, offline
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
