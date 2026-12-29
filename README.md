# Lento

**A free MIDI visualizer for Mac that also writes the sheet music.** Paste a YouTube link or drop in an MP3 of a piano song. Lento works out every note, then plays it back as falling notes, as sheet music, or both at once.

[**Download for Mac**](https://github.com/gutowskid777/lento/releases/latest/download/Lento.dmg) · [Try the demo in your browser](https://lento.dylangutowski.com/demo/) · [lento.dylangutowski.com](https://lento.dylangutowski.com)

![Lento playing Clair de lune as falling notes](docs/visualizer.jpg)

![A YouTube link or an MP3 becomes a visualizer, sheet music, or both](docs/views.jpg)

## What it does

- **Takes almost anything.** YouTube links, MP3s and other audio, videos, MIDI and MusicXML files, and PDFs or photos of printed sheet music.
- **Works on full songs.** It pulls the piano out of the mix first. A recording of only piano comes out the most accurate.
- **Helps you practice.** Slow it down to a quarter of the speed, or type the tempo you want, and loop the part you are working on.
- **Lets you fix it.** Any note in the sheet music can be moved, changed or removed.
- **Exports** a PDF to print, MIDI, or MusicXML for apps like MuseScore.
- **Stays on your Mac.** No account, no ads, no uploads.

## Installing

You need a Mac with an Apple chip (M1 or newer) and macOS 13 or later.

1. Open `Lento.dmg` and drag Lento into Applications.
2. The first time you open it, macOS will stop it, because Lento is not registered with Apple. Go to System Settings, then Privacy & Security, scroll down, and click **Open Anyway**. You only do this once.

## Building it yourself

See [BUILDING.md](BUILDING.md).

## Thanks

Lento stands on other people's work: [Transkun](https://github.com/Yujia-Yan/Transkun) by Yujia Yan and Zhiyao Duan (hearing the notes), [Neothesia](https://github.com/PolyMeilex/Neothesia) (running Transkun fast on a Mac), [Demucs](https://github.com/facebookresearch/demucs) by Meta AI (pulling the piano out of a song), [homr](https://github.com/liebharc/homr) (reading printed pages), [Verovio](https://www.verovio.org) (drawing the score), [yt-dlp](https://github.com/yt-dlp/yt-dlp), and the Salamander Grand Piano by Alexander Holm. The demo is [Clair de lune](https://soundcloud.com/laurensgoedhart/claude-debussys-clair-de-lune) played by Laurens Goedhart, used under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/).

## License

GPL-3.0-or-later. The part that reads printed pages (homr) is AGPL-3.0. Only import music you have the right to use.

Made by [Dylan Gutowski](https://dylangutowski.com).
