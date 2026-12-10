# ChordSketch

A lead-sheet and reharmonization studio for pianists. Place chords directly over lyric syllables, hear them played back, and try out alternate harmonies.

## Features

- Build chords by tapping (root, quality, extensions, bass) or by typing them
- Play a chord on a MIDI keyboard and have it named for you
- Look up a chord by spelling its notes from the bottom up
- Hear a chord, a line or a whole pass on a built-in piano synth, with tempo control
- Add an alternate chord row to a line, or stack a substitute above a single chord
- Duplicate and modulate passes, and transpose to any key
- Auto-save, with version history
- Start from a sample sheet (Seed / Import, then Samples)
- Export to a one-page US Letter PDF (through print), ChordPro (`.cho`) or JSON

## Run it

Requires Node.js 20.9 or later.

```bash
git clone https://github.com/kg1128/chordsketch.git
cd chordsketch
npm install
npm run dev
```

Open http://localhost:3000.

ChordSketch has no login. Run it on your own computer, and do not put it on the public internet as is.

## Where sheets are saved

Each sheet is saved as `.json` and `.cho` in `./sheets`. To use another folder, such as one that syncs to the cloud, copy `.env.example` to `.env.local` and set `CHORDSKETCH_SHEETS_DIR`. Use a folder just for ChordSketch, because deleting a sheet in the app deletes its files there.

## Optional: transcribe a recording

`scripts/transcribe_piano_vocal.py` turns a piano and vocal recording into timed notes and lyrics. It is experimental, and needs Python 3.11, ffmpeg, Demucs, `piano_transcription_inference` and `faster-whisper`. The app does not need it.

## Tests

```bash
npm test
npm run typecheck
npm run build
```

## License

[MIT](LICENSE)

The MIT license covers the code. The sample songs belong to their respective owners. Misty and Kyogenshou include chords only, with blank lyric lines for you to fill in.
