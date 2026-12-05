// Pemutar — port dari js/audio.js (bagian murni; output via rodio)
use crate::data::Track;
use crate::synth::Synth;
use rodio::buffer::SamplesBuffer;
use rodio::{Decoder, OutputStream, OutputStreamHandle, Sink};

pub struct Player {
    queue: Vec<Track>,
    index: usize,
    _stream: OutputStream,
    _handle: OutputStreamHandle,
    sink: Option<Sink>,
    playing: bool,
    pub volume: f32,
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
        })
    }

    pub fn set_queue(&mut self, tracks: Vec<Track>) {
        self.queue = tracks;
        self.index = 0;
    }

    pub fn current(&self) -> Option<&Track> {
        self.queue.get(self.index)
    }

    pub fn play(&mut self) {
        let Some(track) = self.current().cloned() else {
            return;
        };
        let handle = self._handle.clone();
        if track.src.is_empty() {
            // fallback: mainan sintetis tenar (bukan `- sum)
            if let Ok(sink) = Sink::try_new(&handle) {
                sink.set_volume(self.volume);
                let _ = self.play_synth(&sink, track.seed, track.dur);
                self.sink = Some(sink);
            }
        } else if let Ok(mut resp) = reqwest::blocking::get(&track.src) {
            // stream URL (preview iTunes / Jamendo)
            let mut bytes = Vec::new();
            let _ = std::io::copy(&mut resp, &mut bytes);
            let reader = std::io::Cursor::new(bytes);
            if let (Ok(decoder), Ok(sink)) = (Decoder::new(reader), Sink::try_new(&handle)) {
                sink.set_volume(self.volume);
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
        sink.play();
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
        } else {
            if let Some(s) = &self.sink {
                s.play();
                self.playing = true;
            } else {
                self.play();
            }
        }
    }

    pub fn next(&mut self) {
        if self.index + 1 < self.queue.len() {
            self.index += 1;
            self.stop();
            self.play();
        }
    }

    pub fn prev(&mut self) {
        if self.index > 0 {
            self.index -= 1;
            self.stop();
            self.play();
        }
    }

    pub fn stop(&mut self) {
        if let Some(s) = &self.sink {
            s.stop();
        }
        self.sink = None;
        self.playing = false;
    }

    pub fn is_playing(&self) -> bool {
        self.playing
    }

    pub fn set_volume(&mut self, v: f32) {
        self.volume = v;
        if let Some(s) = &self.sink {
            s.set_volume(v);
        }
    }
}
