// Spotifree native (Rust/egui) — migrasi paksa UI full Rust.
// v0.1: jendela + home (lokal), pencarian, antrean, kontrol pemutar.
mod data;
mod player;

use data::Track;
use eframe::egui;
use player::Player;

struct App {
    player: Option<Player>,
    tracks: Vec<Track>,
    query: String,
    results: Vec<Track>,
    searched: bool,
}

impl Default for App {
    fn default() -> Self {
        Self {
            player: Player::new(),
            tracks: data::local_tracks(),
            query: String::new(),
            results: Vec::new(),
            searched: false,
        }
    }
}

impl App {
    fn do_search(&mut self) {
        let q = self.query.trim().to_string();
        if q.is_empty() {
            self.searched = false;
            self.results.clear();
            return;
        }
        self.results = data::fetch_music(&q);
        self.searched = true;
    }
}

impl eframe::App for App {
    fn update(&mut self, ctx: &egui::Context, _frame: &mut eframe::Frame) {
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
                    if let Some(p) = &mut self.player { p.prev(); }
                }
                if ui.button("⏭").clicked() {
                    if let Some(p) = &mut self.player { p.next(); }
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
                if ui.add(egui::Slider::new(&mut vol, 0.0..=1.0).text("Vol")).changed() {
                    if let Some(p) = &mut self.player {
                        p.set_volume(vol);
                    }
                }
            });
        });

        egui::TopBottomPanel::top("nav").show(ctx, |ui| {
            ui.horizontal(|ui| {
                ui.heading("Spotifree");
                ui.separator();
                ui.add(egui::TextEdit::singleline(&mut self.query).hint_text("Cari lagu/artis...").desired_width(240.0));
                if ui.button("Cari").clicked() {
                    self.do_search();
                }
            });
        });

        egui::CentralPanel::default().show(ctx, |ui| {
            ui.heading(if self.searched { "Hasil Pencarian" } else { "Katalog Lokal" });
            let list: Vec<Track> = if self.searched {
                self.results.clone()
            } else {
                self.tracks.clone()
            };
            egui::ScrollArea::vertical().show(ui, |ui| {
                for t in list {
                    ui.horizontal(|ui| {
                        if ui.button("▶").clicked() {
                            if let Some(p) = &mut self.player {
                                p.set_queue(vec![t.clone()]);
                                p.play();
                            }
                        }
                        ui.label(format!("{} — {}", t.title, t.artist));
                        if ui.small_button("Redio").clicked() {
                            // placeholder: antrean seed
                            if let Some(p) = &mut self.player {
                                p.set_queue(vec![t.clone()]);
                            }
                        }
                    });
                }
            });
        });
    }
}

fn main() -> eframe::Result {
    let options = eframe::NativeOptions {
        viewport: egui::ViewportBuilder::default().with_inner_size([900.0, 600.0]),
        ..Default::default()
    };
    eframe::run_native("Spotifree", options, Box::new(|_cc| Ok(Box::new(App::default()))))
}
