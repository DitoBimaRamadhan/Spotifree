// Sintesis offline — port dari MusicGenerator (js/audio.js).
// Sama pola musikal (seed → chord/progression/bpm) + oscillator type,
// tapi dirender ke buffer PCM mono 44.1kHz (rodio), bukan scheduling WebAudio
// real-time (clock beda, sehingga hasil audio tidak bit-identical — hanya
// struktur musik yg sama). Ini deliberately simplified vs fizik sample-clock.

const SAMPLE_RATE: u32 = 44100;

pub struct Synth {
    step_dur: f64,
    total: f64,
    chords: Vec<Chord>,
}

struct Chord {
    root: f64,
    tones: [f64; 3],
}

#[derive(Clone, Copy)]
struct Tone {
    freq: f64,
    amp: f32,
    shape: Shape,
    dur: f64,
    attack: f64,
}

#[derive(Clone, Copy)]
enum Shape {
    Triangle,
    Sawtooth,
    Sine,
}

// PRNG deterministik dari seed — sama dgn `_build` di audio.js.
struct Rng {
    a: u32,
}
impl Rng {
    fn new(seed: u64) -> Self {
        Self { a: seed as u32 }
    }
    fn next(&mut self) -> f64 {
        self.a = self.a.wrapping_add(0x6D2B79F5);
        let mut t = self.a;
        t = (t ^ (t >> 15)).wrapping_mul(t | 1);
        t ^= t.wrapping_add((t ^ (t >> 7)).wrapping_mul(t | 61));
        ((t ^ (t >> 14)) as f64) / 4294967296.0
    }
}

fn freq(root_midi: i32, semis: i32) -> f64 {
    440.0 * 2.0_f64.powf((root_midi + semis - 69) as f64 / 12.0)
}

impl Synth {
    pub fn new(seed: u64, total: f64) -> Self {
        let mut r = Rng::new(seed);
        let root_midi = 48 + (r.next() * 12.0) as i32; // C2..B2
        let bpm = 72 + (r.next() * 48.0) as i32; // 72-119
        let step_dur = 60.0 / bpm as f64 / 4.0;
        let total = if total > 0.0 { total } else { 120.0 };
        let scale = [0, 2, 4, 5, 7, 9, 11]; // mayor
        let prog = [0, 5, 3, 4]; // I IV vi V
        let chords: Vec<Chord> = prog
            .iter()
            .map(|&d| {
                let tones = [0, 2, 4].map(|i| freq(root_midi, scale[(d + i) % 7] + 12));
                Chord {
                    root: freq(root_midi, scale[d] - 12),
                    tones,
                }
            })
            .collect();
        Self {
            step_dur,
            total,
            chords,
        }
    }

    // Render seluruh lagu ke buffer f32 mono.
    pub fn render(&self) -> Vec<f32> {
        let n = (self.total * SAMPLE_RATE as f64) as usize;
        let mut out = vec![0.0_f32; n + (SAMPLE_RATE as usize) / 2];
        let mut idx = 0usize;
        let mut t = 0.0;
        while t < self.total {
            let bar = (idx / 16) % 4;
            let s16 = idx % 16;
            let chord = &self.chords[bar];
            let t0 = t;
            // bass tiap ketukan (s16 % 4 == 0)
            if s16.is_multiple_of(4) {
                self.add_tone(
                    &mut out,
                    t0,
                    Tone {
                        freq: chord.root,
                        amp: 0.22,
                        shape: Shape::Triangle,
                        dur: self.step_dur * 3.6,
                        attack: 0.02,
                    },
                );
            }
            // pad tiap 2 ketukan
            if s16.is_multiple_of(8) {
                for f in chord.tones {
                    self.add_tone(
                        &mut out,
                        t0,
                        Tone {
                            freq: f,
                            amp: 0.06,
                            shape: Shape::Sine,
                            dur: self.step_dur * 7.5,
                            attack: 0.5,
                        },
                    );
                }
            }
            // arpeggio pluck tiap 16th
            let arp = if idx.is_multiple_of(2) {
                [0, 2, 1, 2]
            } else {
                [1, 0, 2, 1]
            };
            let f = chord.tones[arp[s16 % 4]] * 2.0;
            if s16.is_multiple_of(2) {
                self.add_tone(
                    &mut out,
                    t0,
                    Tone {
                        freq: f,
                        amp: 0.05,
                        shape: Shape::Sawtooth,
                        dur: 0.08,
                        attack: 0.02,
                    },
                );
            }
            // kick tiap bar
            if s16 == 0 {
                self.add_kick(&mut out, t0, 0.5);
            }
            idx += 1;
            t += self.step_dur;
        }
        out
    }

    fn add_tone(&self, out: &mut [f32], start: f64, tone: Tone) {
        let Tone {
            freq,
            amp,
            shape,
            dur,
            attack,
        } = tone;
        let s0 = (start * SAMPLE_RATE as f64) as usize;
        let n = (dur * SAMPLE_RATE as f64) as usize;
        for i in 0..n {
            let si = s0 + i;
            if si >= out.len() {
                break;
            }
            let tt = i as f64 / SAMPLE_RATE as f64;
            let v = match shape {
                Shape::Triangle => {
                    (2.0 / std::f64::consts::PI)
                        * (2.0 * std::f64::consts::PI * freq * tt).sin().asin()
                }
                Shape::Sawtooth => 2.0 * (freq * tt).fract() - 1.0,
                Shape::Sine => (2.0 * std::f64::consts::PI * freq * tt).sin(),
            };
            // envelope: attack exponential + release
            let env = if tt < attack {
                (tt / attack) as f32
            } else {
                let rel = dur - tt;
                if rel < 0.1 {
                    (rel / 0.1) as f32
                } else {
                    1.0
                }
            };
            out[si] += (v as f32) * amp * env;
        }
    }

    fn add_kick(&self, out: &mut [f32], start: f64, amp: f32) {
        let s0 = (start * SAMPLE_RATE as f64) as usize;
        let n = (0.25 * SAMPLE_RATE as f64) as usize;
        for i in 0..n {
            let si = s0 + i;
            if si >= out.len() {
                break;
            }
            let tt: f64 = i as f64 / SAMPLE_RATE as f64;
            let f = 120.0_f64 * (40.0_f64 / 120.0_f64).powf(tt / 0.25);
            let v = (2.0 * std::f64::consts::PI * f * tt).sin();
            let env = if tt < 0.2 {
                1.0
            } else {
                ((0.25 - tt) / 0.05).max(0.0)
            };
            out[si] += (v as f32) * amp * env as f32;
        }
    }

    pub fn sample_rate(&self) -> u32 {
        SAMPLE_RATE
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn render_deterministic() {
        let a = Synth::new(11, 8.0).render();
        let b = Synth::new(11, 8.0).render();
        assert_eq!(a.len(), b.len());
        assert!(
            a.iter().zip(b.iter()).all(|(x, y)| x == y),
            "sama seed harus sama output"
        );
        assert!(a.iter().any(|s| s.abs() > 1e-6), "harus ada audio non-diam");
    }

    #[test]
    fn render_length_matches_total() {
        let s = Synth::new(23, 10.0);
        let out = s.render();
        let expected = (10.0 * SAMPLE_RATE as f64) as usize + (SAMPLE_RATE as usize) / 2;
        assert_eq!(out.len(), expected);
    }

    #[test]
    fn different_seed_differences() {
        let a = Synth::new(11, 4.0).render();
        let b = Synth::new(23, 4.0).render();
        assert_ne!(a, b, "seed beda harus menghasilkan musikal beda");
    }
}
