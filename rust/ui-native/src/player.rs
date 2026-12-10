// Pemutar — port dari js/audio.js (bagian murni; output via rodio)
use crate::data::Track;
use crate::synth::Synth;
use rodio::buffer::SamplesBuffer;
use rodio::{Decoder, OutputStream, OutputStreamHandle, Sink};

// PRNG sederhana (xorshift*) utk shuffle deterministik per-sesi.
struct Rng {
    s: u64,
}
impl Rng {
    fn new(seed: u64) -> Self {
        Self { s: seed.max(1) }
    }
    fn next_u64(&mut self) -> u64 {
        let mut x = self.s;
        x ^= x >> 12;
        x ^= x << 25;
        x ^= x >> 27;
        self.s = x;
        x.wrapping_mul(0x2545F4914F6CDD1D)
    }
    fn below(&mut self, n: usize) -> usize {
        if n == 0 {
            return 0;
        }
        (self.next_u64() % n as u64) as usize
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Repeat {
    Off,
    All,
    One,
}

pub struct Player {
    queue: Vec<Track>,
    index: usize,
    _stream: OutputStream,
    _handle: OutputStreamHandle,
    sink: Option<Sink>,
    playing: bool,
    pub volume: f32,
    pub shuffle: bool,
    pub repeat: Repeat,
    pub rate: f32,
    rng: Rng,
}

impl Player {
    pub fn new() -> Option<Self> {
        let (_stream, handle) = OutputStream::try_default().ok()?;
        Some(Self {
            queue: Vec::new(),
            index: 0,
            _stream,
            _handle: handle,
            sink: None,
            playing: false,
            volume: 0.8,
            shuffle: false,
            repeat: Repeat::Off,
            rate: 1.0,
            rng: Rng::new(0x9E3779B97F4A7C15),
        })
    }

    pub fn set_queue(&mut self, tracks: Vec<Track>) {
        self.queue = tracks;
        self.index = 0;
    }

    pub fn current(&self) -> Option<&Track> {
        self.queue.get(self.index)
    }

    pub fn current_index(&self) -> usize {
        self.index
    }

    pub fn play(&mut self) {
        let Some(track) = self.current().cloned() else {
            return;
        };
        let handle = self._handle.clone();
        if track.src.is_empty() {
            if let Ok(sink) = Sink::try_new(&handle) {
                sink.set_volume(self.volume);
                sink.set_speed(self.rate);
                let _ = self.play_synth(&sink, track.seed, track.dur);
                self.sink = Some(sink);
            }
        } else if let Ok(mut resp) = reqwest::blocking::get(&track.src) {
            let mut bytes = Vec::new();
            let _ = std::io::copy(&mut resp, &mut bytes);
            let reader = std::io::Cursor::new(bytes);
            if let (Ok(decoder), Ok(sink)) = (Decoder::new(reader), Sink::try_new(&handle)) {
                sink.set_volume(self.volume);
                sink.set_speed(self.rate);
                sink.append(decoder);
                sink.play();
                self.sink = Some(sink);
            }
        }
        self.playing = true;
    }

    fn play_synth(&self, sink: &Sink, seed: u64, dur: u64) -> Result<(), String> {
        let synth = Synth::new(seed, dur as f64);
        let samples = synth.render();
        let buf = SamplesBuffer::new(1, synth.sample_rate(), samples);
        sink.append(buf);
        Ok(())
    }

    pub fn pause(&mut self) {
        if let Some(s) = &self.sink {
            s.pause();
        }
        self.playing = false;
    }

    pub fn toggle(&mut self) {
        if self.playing {
            self.pause();
        } else if let Some(s) = &self.sink {
            s.play();
            self.playing = true;
        } else {
            self.play();
        }
    }

    // Pilih index berikutnya sesuai mode (shuffle/repeat).
    // Return None jika harus berhenti (akhir antrean, repeat off).
    fn next_index(&mut self) -> Option<usize> {
        let n = self.queue.len();
        if n == 0 {
            return None;
        }
        if n == 1 {
            return Some(0);
        }
        if self.shuffle {
            return Some(self.rng.below(n));
        }
        let ni = self.index + 1;
        if ni < n {
            return Some(ni);
        }
        match self.repeat {
            Repeat::All => Some(0),
            Repeat::Off => None,
            Repeat::One => Some(self.index),
        }
    }

    pub fn next(&mut self) {
        if let Some(ni) = self.next_index() {
            self.stop();
            self.index = ni;
            self.play();
        }
    }

    pub fn prev(&mut self) {
        if self.queue.is_empty() {
            return;
        }
        let ni = if self.index == 0 {
            self.queue.len() - 1
        } else {
            self.index - 1
        };
        self.stop();
        self.index = ni;
        self.play();
    }

    pub fn stop(&mut self) {
        if let Some(s) = &self.sink {
            s.stop();
        }
        self.sink = None;
        self.playing = false;
    }

    pub fn jump_to(&mut self, i: usize) {
        if i >= self.queue.len() {
            return;
        }
        self.stop();
        self.index = i;
        self.play();
    }

    pub fn remove_at(&mut self, i: usize) {
        if i >= self.queue.len() {
            return;
        }
        self.queue.remove(i);
        if self.queue.is_empty() {
            self.stop();
            self.index = 0;
            return;
        }
        if i < self.index {
            self.index -= 1;
        } else if i == self.index {
            self.index = self.index.min(self.queue.len() - 1);
            self.stop();
            self.play();
        }
    }

    pub fn queue_len(&self) -> usize {
        self.queue.len()
    }

    pub fn queue_track(&self, i: usize) -> Option<&Track> {
        self.queue.get(i)
    }

    pub fn toggle_shuffle(&mut self) -> bool {
        self.shuffle = !self.shuffle;
        self.shuffle
    }

    pub fn cycle_repeat(&mut self) -> Repeat {
        self.repeat = match self.repeat {
            Repeat::Off => Repeat::All,
            Repeat::All => Repeat::One,
            Repeat::One => Repeat::Off,
        };
        self.repeat
    }

    pub fn is_playing(&self) -> bool {
        self.playing
    }

    /// `true` bila sink audio aktif tapi sudah habis (track tuntas) — autoplay.
    pub fn finished(&self) -> bool {
        self.playing && self.sink.as_ref().is_some_and(|s| s.empty())
    }

    pub fn set_volume(&mut self, v: f32) {
        self.volume = v;
        if let Some(s) = &self.sink {
            s.set_volume(v);
        }
    }

    pub fn set_rate(&mut self, r: f32) {
        self.rate = r.clamp(0.5, 2.0);
        if let Some(s) = &self.sink {
            s.set_speed(self.rate);
        }
    }
}
