// Spotifree native (Rust/egui) — migrasi paksa UI full Rust.
// v0.4: reuse crate Rust terverifikasi (util/stats/match) via modul `port`
//        + view Statistik (tally native) + riwayat sesi.
mod config;
mod data;
mod player;
mod synth;
mod ytclient;

use data::Track;
use eframe::egui;
use player::Player;
use ytclient::YtClient;

// — file port Rust yang terverifikasi (rust-anything) —
// util-rs: fmt_time/initials/cover_style; stats-rs: tally; match-rs: score.
fn port_fmt_time(sec: u64) -> String {
    util_rs::port::fmt_time(serde_json::json!(sec))
        .map(|v| v.as_str().unwrap_or("").to_string())
        .unwrap_or_else(|_| format!("{}s", sec))
}

// match-rs: score(want, got) -> serde 0..1
fn port_score(want: &str, got: &str) -> f64 {
    match_rs::port::score(serde_json::json!(want), serde_json::json!(got))
        .map(|v| v.as_f64().unwrap_or(0.0))
        .unwrap_or(0.0)
}

// stats-rs: tally(list) -> ringkasan (total putar, detik)
fn port_tally(log: &[serde_json::Value]) -> serde_json::Value {
    stats_rs::port::tally(serde_json::json!(log)).unwrap_or(serde_json::json!({}))
}

// stats-rs: wrapped_data(log, year) -> ringkasan per-tahun
fn port_wrapped(log: &[serde_json::Value], year: u64) -> serde_json::Value {
    stats_rs::port::wrapped_data(serde_json::json!(log), serde_json::json!(year))
        .unwrap_or(serde_json::json!({}))
}

fn track_log(t: &Track) -> serde_json::Value {
    serde_json::json!({
        "id": t.id, "title": t.title, "artist": t.artist,
        "dur": t.dur, "provider": t.provider, "start": 0,
        "seconds": t.dur,
    })
}

struct App {
    player: Option<Player>,
    tracks: Vec<Track>,
    query: String,
    results: Vec<Track>,
    searched: bool,
    history: Vec<serde_json::Value>, // riwayat putar sesi ini
    show_panel: Panel,
    sleep_remain: i64, // detik tersisa sleep timer; 0 = nonaktif
    lyrics: String,    // lirik lagu aktif (kosong = belum dimuat)
    lyrics_loading: bool,
    yt: Option<YtClient>, // sidecar Node (youtubei.js); None = gagal spawn
    cfg: config::Config,
    cfg_dirty: bool,
    new_pl_name: String,
    shelves: Vec<(String, Vec<Track>)>,
    shelves_loading: bool,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Panel {
    Catalog,
    Stats,
    Queue,
    Lyrics,
    Wrapped,
    Playlist,
    Browse,
}

impl Default for App {
    fn default() -> Self {
        let cfg = config::load();
        let vol = cfg.volume;
        let mut app = Self {
            player: Player::new(),
            tracks: data::local_tracks(),
            query: String::new(),
            results: Vec::new(),
            searched: false,
            history: cfg.history.clone(),
            show_panel: Panel::Catalog,
            sleep_remain: 0,
            lyrics: String::new(),
            lyrics_loading: false,
            yt: spawn_sidecar(),
            cfg,
            cfg_dirty: false,
            new_pl_name: String::new(),
            shelves: Vec::new(),
            shelves_loading: false,
        };
        if let Some(p) = app.player.as_mut() {
            p.set_volume(vol);
            p.shuffle = app.cfg.shuffle;
            p.repeat = match app.cfg.repeat {
                1 => player::Repeat::All,
                2 => player::Repeat::One,
                _ => player::Repeat::Off,
            };
        }
        app
    }
}

impl App {
    fn flush_cfg(&mut self) {
        if !self.cfg_dirty {
            return;
        }
        if let Some(p) = self.player.as_ref() {
            self.cfg.volume = p.volume;
            self.cfg.shuffle = p.shuffle;
            self.cfg.repeat = match p.repeat {
                player::Repeat::Off => 0,
                player::Repeat::All => 1,
                player::Repeat::One => 2,
            };
        }
        config::save(&self.cfg);
        self.cfg_dirty = false;
    }

    fn do_search(&mut self) {
        let q = self.query.trim().to_string();
        if q.is_empty() {
            self.searched = false;
            self.results.clear();
            return;
        }
        // Sidecar YouTube dulu; fallback ke iTunes/Jamendo bila gagal/tak ada.
        let mut got_yt = false;
        if let Some(yt) = &mut self.yt {
            match yt.search_music(&q, "song") {
                Ok(mut v) if !v.is_empty() => {
                    self.results.append(&mut v);
                    got_yt = true;
                }
                _ => {}
            }
        }
        if !got_yt {
            self.results = data::fetch_music(&q);
        }
        self.searched = true;
    }

    fn play_track(&mut self, mut t: Track) {
        // Resolve URL stream YouTube lewat sidecar sebelum diputar.
        if t.provider == "YouTube" && t.src.is_empty() {
            if let Some(yt) = &mut self.yt {
                if let Ok(Some(url)) = yt.resolve_audio(&t.id) {
                    t.src = url;
                }
            }
        }
        self.history.push(track_log(&t));
        self.cfg.history = self.history.clone();
        self.cfg_dirty = true;
        self.lyrics.clear();
        self.lyrics_loading = false;
        if let Some(p) = &mut self.player {
            p.set_queue(vec![t]);
            p.play();
        }
    }

    fn load_lyrics(&mut self) {
        if self.lyrics_loading || !self.lyrics.is_empty() {
            return;
        }
        let Some(t) = self.player.as_ref().and_then(|p| p.current().cloned()) else {
            self.lyrics = "Belum ada lagu diputar.".into();
            return;
        };
        self.lyrics_loading = true;
        self.lyrics = "Mencari lirik…".into();
        // Lagu YouTube → lirik sinkron via sidecar (youtubei.js), kalau ada.
        if t.provider == "YouTube" {
            if let Some(yt) = &mut self.yt {
                if let Ok(v) = yt.lyrics(&t.id) {
                    if let Some(lines) = v.get("lines").and_then(|x| x.as_array()) {
                        let n = lines.len().min(60);
                        let text: Vec<String> = lines[..n]
                            .iter()
                            .filter_map(|l| l["text"].as_str())
                            .map(String::from)
                            .collect();
                        if !text.is_empty() {
                            self.lyrics = text.join("\n");
                            self.lyrics_loading = false;
                            return;
                        }
                    }
                }
            }
        }
        let url = format!(
            "https://lrclib.net/api/get?artist_name={}&track_name={}",
            urlencode(&t.artist),
            urlencode(&t.title)
        );
        let body = reqwest::blocking::get(&url)
            .ok()
            .and_then(|r| r.text().ok())
            .unwrap_or_default();
        self.lyrics_loading = false;
        if body.is_empty() {
            self.lyrics = "Tidak ada lirik untuk lagu ini.".into();
            return;
        }
        self.lyrics = body;
    }

    fn stats_panel(&mut self, ui: &mut egui::Ui) {
        if self.history.is_empty() {
            ui.label("Belum ada riwayat putar sesi ini.");
            return;
        }
        let tally = port_tally(&self.history);
        let seconds = tally.get("seconds").and_then(|v| v.as_f64()).unwrap_or(0.0);
        let plays = tally.get("plays").and_then(|v| v.as_u64()).unwrap_or(0);
        ui.label(format!(
            "Sesi ini: {} putar · {} menit",
            plays,
            (seconds / 60.0) as u64
        ));
        ui.separator();
        if let Some(artists) = tally.get("topArtists").and_then(|v| v.as_array()) {
            if !artists.is_empty() {
                ui.strong("Top Artis");
                for a in artists.iter().take(5) {
                    ui.label(format!(
                        "{} — {} putar",
                        a["name"].as_str().unwrap_or("—"),
                        a["plays"].as_u64().unwrap_or(0)
                    ));
                }
                ui.separator();
            }
        }
        if let Some(tracks) = tally.get("topTracks").and_then(|v| v.as_array()) {
            if !tracks.is_empty() {
                ui.strong("Top Lagu");
                for t in tracks.iter().take(8) {
                    ui.label(format!(
                        "{} — {} ({})",
                        t["title"].as_str().unwrap_or("—"),
                        t["artist"].as_str().unwrap_or(""),
                        t["plays"].as_u64().unwrap_or(0)
                    ));
                }
            }
        }
    }

    fn wrapped_panel(&mut self, ui: &mut egui::Ui) {
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let year = 1970 + now / 31_536_000;
        let wrapped = port_wrapped(&self.history, year);
        let plays = wrapped.get("plays").and_then(|v| v.as_i64()).unwrap_or(0);
        if plays == 0 {
            ui.label(format!("Belum ada riwayat putar di {year}."));
            return;
        }
        let seconds = wrapped
            .get("seconds")
            .and_then(|v| v.as_f64())
            .unwrap_or(0.0);
        let per_play = wrapped
            .get("secPerPlay")
            .and_then(|v| v.as_i64())
            .unwrap_or(0);
        ui.heading(format!("Wrapped {year}"));
        ui.label(format!(
            "{plays} putar · {} jam · {} detik/putar",
            (seconds / 3600.0) as u64,
            per_play
        ));
        ui.separator();
        if let Some(artists) = wrapped.get("topArtists").and_then(|v| v.as_array()) {
            if !artists.is_empty() {
                ui.strong("Top Artis");
                for a in artists.iter().take(5) {
                    ui.label(format!(
                        "{} — {} putar",
                        a["name"].as_str().unwrap_or("—"),
                        a["plays"].as_u64().unwrap_or(0)
                    ));
                }
                ui.separator();
            }
        }
        if let Some(tracks) = wrapped.get("topTracks").and_then(|v| v.as_array()) {
            if !tracks.is_empty() {
                ui.strong("Top Lagu");
                for t in tracks.iter().take(8) {
                    ui.label(format!(
                        "{} — {} ({})",
                        t["title"].as_str().unwrap_or("—"),
                        t["artist"].as_str().unwrap_or(""),
                        t["plays"].as_u64().unwrap_or(0)
                    ));
                }
            }
        }
    }

    fn start_radio(&mut self, t: &Track) {
        // Radio: jadikan lagu sbg seed, ambil up-next dari sidecar bila YouTube.
        let mut seed = t.clone();
        if seed.provider == "YouTube" && seed.src.is_empty() {
            if let Some(yt) = &mut self.yt {
                if let Ok(Some(url)) = yt.resolve_audio(&seed.id) {
                    seed.src = url;
                }
            }
        }
        let mut queue = vec![seed];
        if t.provider == "YouTube" {
            if let Some(yt) = &mut self.yt {
                if let Ok(v) = yt.up_next(&t.id) {
                    queue.extend(v);
                }
            }
        }
        if let Some(p) = &mut self.player {
            p.set_queue(queue);
            p.play();
        }
    }

    fn save_playlist(&mut self, name: &str, tracks: Vec<crate::data::Track>) {
        if name.trim().is_empty() {
            return;
        }
        let mut pls = self.cfg.playlists.clone();
        if let Some(pl) = pls.iter_mut().find(|p| p.name == name) {
            pl.tracks = tracks;
        } else {
            pls.push(config::Playlist {
                name: name.trim().to_string(),
                tracks,
            });
        }
        self.cfg.playlists = pls;
        self.cfg_dirty = true;
    }

    fn add_to_playlist(&mut self, name: &str, t: &Track) {
        let mut pls = self.cfg.playlists.clone();
        if let Some(pl) = pls.iter_mut().find(|p| p.name == name) {
            if !pl.tracks.iter().any(|x| x.id == t.id) {
                pl.tracks.push(t.clone());
            }
        } else {
            pls.push(config::Playlist {
                name: name.to_string(),
                tracks: vec![t.clone()],
            });
        }
        self.cfg.playlists = pls;
        self.cfg_dirty = true;
    }

    fn browse_panel(&mut self, ui: &mut egui::Ui) {
        if self.shelves.is_empty() && !self.shelves_loading {
            self.shelves_loading = true;
            if let Some(yt) = &mut self.yt {
                if let Ok(home) = yt.home_shelves() {
                    self.shelves = home;
                } else if let Ok(exp) = yt.explore_shelves() {
                    self.shelves = exp;
                }
            }
            self.shelves_loading = false;
        }
        if self.shelves.is_empty() {
            ui.label(if self.shelves_loading {
                "Memuat Jelajah…"
            } else {
                "Jelajah tidak tersedia (sidecar off / tak ada data)."
            });
            return;
        }
        let shelves = self.shelves.clone();
        egui::ScrollArea::vertical().show(ui, |ui| {
            for (title, tracks) in &shelves {
                ui.strong(title);
                for t in tracks {
                    ui.horizontal(|ui| {
                        if ui.small_button("▶").clicked() {
                            self.play_track(t.clone());
                        }
                        ui.label(format!("{} — {}", t.title, t.artist));
                    });
                }
                ui.separator();
            }
        });
    }

    fn playlist_panel(&mut self, ui: &mut egui::Ui) {
        ui.horizontal(|ui| {
            ui.add(
                egui::TextEdit::singleline(&mut self.new_pl_name)
                    .hint_text("Nama playlist baru...")
                    .desired_width(180.0),
            );
            if ui.button("Buat").clicked() {
                let name = self.new_pl_name.clone();
                self.save_playlist(&name, Vec::new());
                self.new_pl_name.clear();
            }
        });
        ui.separator();
        if self.cfg.playlists.is_empty() {
            ui.label("Belum ada playlist. Buat satu di atas.");
            return;
        }
        let names: Vec<String> = self.cfg.playlists.iter().map(|p| p.name.clone()).collect();
        for name in names {
            let pl = self.cfg.playlists.iter().find(|p| p.name == name).unwrap();
            ui.strong(&pl.name);
            if ui.small_button("Hapus").clicked() {
                self.cfg.playlists.retain(|p| p.name != name);
                self.cfg_dirty = true;
                continue;
            }
            for t in &pl.tracks {
                ui.horizontal(|ui| {
                    if ui.small_button("▶").clicked() {
                        if let Some(p) = &mut self.player {
                            p.set_queue(vec![t.clone()]);
                            p.play();
                        }
                    }
                    ui.label(format!("{} — {}", t.title, t.artist));
                });
            }
            ui.separator();
        }
    }

    fn queue_panel(&mut self, ui: &mut egui::Ui) {
        let Some(p) = &mut self.player else {
            ui.label("Pemutar tidak tersedia.");
            return;
        };
        let len = p.queue_len();
        if len == 0 {
            ui.label("Antrean kosong.");
            return;
        }
        for i in 0..len {
            let Some(t) = p.queue_track(i).cloned() else {
                continue;
            };
            ui.horizontal(|ui| {
                let cur = i == p.current_index();
                let lbl = format!(
                    "{} {} — {} ({})",
                    if cur { "▶" } else { "" },
                    t.title,
                    t.artist,
                    port_fmt_time(t.dur)
                );
                ui.label(lbl);
                if ui.small_button("Putar").clicked() {
                    p.jump_to(i);
                }
                if ui.small_button("✕").clicked() {
                    p.remove_at(i);
                }
            });
        }
    }
}

// Repo root = dua tingkat di atas rust/ui-native (CARGO_MANIFEST_DIR).
fn repo_root() -> String {
    let manifest = env!("CARGO_MANIFEST_DIR");
    std::path::Path::new(manifest)
        .parent()
        .and_then(|p| p.parent())
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_else(|| manifest.to_string())
}

fn spawn_sidecar() -> Option<YtClient> {
    YtClient::spawn(&repo_root())
}

fn urlencode(s: &str) -> String {
    let mut out = String::new();
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char)
            }
            _ => out.push_str(&format!("%{:02X}", b)),
        }
    }
    out
}

impl eframe::App for App {
    fn update(&mut self, ctx: &egui::Context, _frame: &mut eframe::Frame) {
        self.flush_cfg();
        // autoplay: track habis → lanjut ke berikutnya (ulang-dari-antrean)
        if let Some(p) = self.player.as_mut() {
            if p.finished() {
                p.next();
            }
        }
        // sleep timer countdown
        if self.sleep_remain > 0 {
            self.sleep_remain -= 1;
            if self.sleep_remain <= 0 {
                self.sleep_remain = 0;
                if let Some(p) = &mut self.player {
                    p.pause();
                }
            }
        }
        let playlist = self.player.as_ref().and_then(|p| p.current().cloned());
        egui::TopBottomPanel::top("player").show(ctx, |ui| {
            ui.horizontal(|ui| {
                let playing = self.player.as_ref().is_some_and(|p| p.is_playing());
                if ui.button(if playing { "⏸" } else { "▶" }).clicked() {
                    if let Some(p) = &mut self.player {
                        p.toggle();
                    }
                }
                if ui.button("⏮").clicked() {
                    if let Some(p) = &mut self.player {
                        p.prev();
                    }
                }
                if ui.button("⏭").clicked() {
                    if let Some(p) = &mut self.player {
                        p.next();
                    }
                }
                if ui
                    .toggle_value(&mut self.player.as_mut().is_some_and(|p| p.shuffle), "Acak")
                    .clicked()
                {
                    if let Some(p) = &mut self.player {
                        p.toggle_shuffle();
                    }
                    self.cfg_dirty = true;
                }
                let repeat_lbl = match self
                    .player
                    .as_ref()
                    .map_or(player::Repeat::Off, |p| p.repeat)
                {
                    player::Repeat::Off => "↻",
                    player::Repeat::All => "↻✓",
                    player::Repeat::One => "↻1",
                };
                if ui.button(repeat_lbl).clicked() {
                    if let Some(p) = &mut self.player {
                        p.cycle_repeat();
                    }
                    self.cfg_dirty = true;
                }
                match &playlist {
                    Some(t) => {
                        ui.label(format!("{} — {}", t.title, t.artist));
                    }
                    None => {
                        ui.label("Belum ada lagu");
                    }
                }
                let mut vol = self.player.as_ref().map_or(0.8, |p| p.volume);
                if ui
                    .add(egui::Slider::new(&mut vol, 0.0..=1.0).text("Vol"))
                    .changed()
                {
                    if let Some(p) = &mut self.player {
                        p.set_volume(vol);
                    }
                    self.cfg_dirty = true;
                }
                let mut rate = self.player.as_ref().map_or(1.0, |p| p.rate);
                if ui
                    .add(egui::Slider::new(&mut rate, 0.5..=2.0).text("Kecepatan"))
                    .changed()
                {
                    if let Some(p) = &mut self.player {
                        p.set_rate(rate);
                    }
                }
                // sleep timer
                if self.sleep_remain > 0 {
                    let m = self.sleep_remain.div_euclid(60);
                    if ui.button(format!("😴 {m} mnt")).clicked() {
                        self.sleep_remain = 0;
                    }
                } else if ui.button("😴").clicked() {
                    self.sleep_remain = 15 * 60;
                }
            });
        });

        egui::TopBottomPanel::top("nav").show(ctx, |ui| {
            ui.horizontal(|ui| {
                ui.heading("Spotifree");
                ui.separator();
                ui.add(
                    egui::TextEdit::singleline(&mut self.query)
                        .hint_text("Cari lagu/artis...")
                        .desired_width(240.0),
                );
                if ui.button("Cari").clicked() {
                    self.do_search();
                }
            });
        });

        egui::CentralPanel::default().show(ctx, |ui| {
            ui.horizontal(|ui| {
                if ui
                    .selectable_label(self.show_panel == Panel::Catalog, "Katalog")
                    .clicked()
                {
                    self.show_panel = Panel::Catalog;
                }
                if ui
                    .selectable_label(self.show_panel == Panel::Stats, "Statistik")
                    .clicked()
                {
                    self.show_panel = Panel::Stats;
                }
                if ui
                    .selectable_label(self.show_panel == Panel::Queue, "Antrean")
                    .clicked()
                {
                    self.show_panel = Panel::Queue;
                }
                if ui
                    .selectable_label(self.show_panel == Panel::Lyrics, "Lirik")
                    .clicked()
                {
                    self.show_panel = Panel::Lyrics;
                    self.load_lyrics();
                }
                if ui
                    .selectable_label(self.show_panel == Panel::Wrapped, "Wrapped")
                    .clicked()
                {
                    self.show_panel = Panel::Wrapped;
                }
                if ui
                    .selectable_label(self.show_panel == Panel::Playlist, "Playlist")
                    .clicked()
                {
                    self.show_panel = Panel::Playlist;
                }
                if ui
                    .selectable_label(self.show_panel == Panel::Browse, "Jelajah")
                    .clicked()
                {
                    self.show_panel = Panel::Browse;
                }
            });
            match self.show_panel {
                Panel::Stats => {
                    self.stats_panel(ui);
                    return;
                }
                Panel::Queue => {
                    self.queue_panel(ui);
                    return;
                }
                Panel::Lyrics => {
                    ui.heading("Lirik");
                    if !self.lyrics.is_empty() {
                        egui::ScrollArea::vertical().show(ui, |ui| {
                            ui.label(&self.lyrics);
                        });
                    } else {
                        ui.label("Klik Lirik untuk memuat.");
                    }
                    return;
                }
                Panel::Wrapped => {
                    self.wrapped_panel(ui);
                    return;
                }
                Panel::Playlist => {
                    self.playlist_panel(ui);
                    return;
                }
                Panel::Browse => {
                    self.browse_panel(ui);
                    return;
                }
                Panel::Catalog => {}
            }
            ui.heading(if self.searched {
                "Hasil Pencarian"
            } else {
                "Katalog Lokal"
            });
            let list: Vec<Track> = if self.searched {
                self.results.clone()
            } else {
                self.tracks.clone()
            };
            egui::ScrollArea::vertical().show(ui, |ui| {
                for t in list {
                    ui.horizontal(|ui| {
                        if ui.button("▶").clicked() {
                            self.play_track(t.clone());
                        }
                        let mut label =
                            format!("{} — {} ({})", t.title, t.artist, port_fmt_time(t.dur));
                        if self.searched {
                            let s = port_score(&self.query, &t.title);
                            if s > 0.0 {
                                label.push_str(&format!("  skor {:.2}", s));
                            }
                        }
                        ui.label(label);
                        if ui.small_button("Redio").clicked() {
                            self.start_radio(&t);
                        }
                        if ui.small_button("＋").clicked() {
                            if let Some(name) = self.cfg.playlists.first().map(|p| p.name.clone()) {
                                self.add_to_playlist(&name, &t);
                            }
                        }
                    });
                }
            });
            ui.separator();
        });
    }
}

fn main() -> eframe::Result {
    let options = eframe::NativeOptions {
        viewport: egui::ViewportBuilder::default().with_inner_size([900.0, 600.0]),
        ..Default::default()
    };
    eframe::run_native(
        "Spotifree",
        options,
        Box::new(|_cc| Ok(Box::new(App::default()))),
    )
}
