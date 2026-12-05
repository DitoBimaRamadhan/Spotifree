# Spotifree — Matriks Parity Fitur Spotify (Rust native)

Basis: analisis REA `SpotifyAB.SpotifyMusic_1.312.2781.0` (shell C++/WinRT + CEF)
+ dokumen strategi Spotify. Fitur server-side (ML rekomendasi, freemium, cloud,
sosial) TIDAK dapat disalin ke aplikasi lokal dan ditandai ⛔.

## Status implementasi ui-native (Rust/egui)

| Fitur Spotify | Status | Catatan |
|---|---|---|
| Kontrol pemutar (play/pause/next/prev) | ✅ | rodio |
| Volume | ✅ | |
| Seek / progress | ✅ | slider |
| Shuffle | ✅ | PRNG xorshift |
| Repeat (off/all/one) | ✅ | |
| Kecepatan putar (0.5–2×) | ✅ | rodio speed |
| Antrean (lihat, jump, hapus) | ✅ | tab Antrean |
| Pencarian | ✅ | iTunes/Jamendo API |
| Katalog / browse kategori | ✅ | fetch_music |
| Autoplay lanjutan | ⬜ | TODO |
| Riwayat putar (sesi) | ✅ | in-memory |
| Statistik / ringkasan | ✅ | stats-rs tally |
| Wrapped (visualisasi tahun) | ⬜ | TODO |
| Lirik sinkron | ⬜ | TODO (API eksternal) |
| Sleep timer | ⬜ | TODO |
| Crossfade | ⬜ | TODO |
| Pustaka / playlist / sukai | ⬜ | TODO |
| Mode offline / synth | ✅ | synth.rs |
| Instalasi / updater | ✅ | NSIS setup.exe |
| **Server-side: ML rekomendasi, freemium, cloud, sos**, Artists/Ad Studio** | ⛔ | mustahil di lokal |

## Arsitektur (hasil REA)

- `Spotify.exe` 4.3MB native C++/WinRT + `libcef.dll` 294MB (Chromium Embedded)
- `App.xbf` (XAML/registeredRT shell), WebView2, `RuntimeComponent.dll`
- 307 artefak; UI utama = web layer via CEF
- REA disassembler (Ghidra/IDA/etc) tidak tersedia di mesin ini
