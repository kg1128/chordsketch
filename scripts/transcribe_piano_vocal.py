"""
Reusable ChordSketch Audio Transcription Pipeline
=================================================
1. Optional YouTube audio download via `uvx yt-dlp`
2. Vocal / Piano separation via Demucs (`htdemucs --two-stems=vocals`)
3. Isolated piano -> note-level MIDI via ByteDance `piano_transcription_inference`
4. Isolated vocals -> word-level timestamps via `faster-whisper`
5. Cross-align chord note stacks (bottom-to-top) with sung lyric word timestamps

Usage (inside a Python 3.11 virtual environment):
  python scripts/transcribe_piano_vocal.py --audio <path.wav|mp3> --out <out_dir>
  python scripts/transcribe_piano_vocal.py --url <youtube_url> --out <out_dir>
"""

import argparse
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']


def midi_to_name(m: int) -> str:
    return f"{NOTE_NAMES[m % 12]}{(m // 12) - 1}"


def find_ffmpeg_dir() -> str | None:
    found = shutil.which("ffmpeg")
    if found:
        return str(Path(found).parent)
    return None


def download_audio(url: str, out_dir: Path, ffmpeg_dir: str | None) -> Path:
    mp3_path = out_dir / "source.mp3"
    cmd = ["uvx", "yt-dlp", "-x", "--audio-format", "mp3", "--audio-quality", "3"]
    if ffmpeg_dir:
        cmd += ["--ffmpeg-location", ffmpeg_dir]
    cmd += ["-o", str(out_dir / "source.%(ext)s"), url]
    print("[1/4] Downloading audio:", " ".join(cmd), flush=True)
    subprocess.run(cmd, check=True)
    if not mp3_path.exists():
        raise FileNotFoundError(f"Expected {mp3_path} after yt-dlp")
    return mp3_path


def separate_stems(audio_path: Path, out_dir: Path) -> tuple[Path, Path]:
    stems_root = out_dir / "stems"
    vocals = stems_root / "htdemucs" / audio_path.stem / "vocals.wav"
    no_vocals = stems_root / "htdemucs" / audio_path.stem / "no_vocals.wav"
    if vocals.exists() and no_vocals.exists():
        print("[1/4] Reusing existing Demucs stems.", flush=True)
        return vocals, no_vocals

    print("[1/4] Separating vocals & piano with Demucs (htdemucs)...", flush=True)
    # Run Demucs via Python API and save using soundfile to avoid torchcodec/torchaudio backend quirks
    import soundfile as sf
    import torch
    import librosa
    from demucs.pretrained import get_model
    from demucs.apply import apply_model

    model = get_model("htdemucs")
    model.eval()
    sr = model.samplerate
    wav_np, _ = librosa.load(str(audio_path), sr=sr, mono=False)
    if wav_np.ndim == 1:
        wav_np = wav_np[None, :]
    if wav_np.shape[0] == 1:
        wav_np = wav_np.repeat(2, axis=0)
    wav_t = torch.from_numpy(wav_np).float().unsqueeze(0)  # (1, 2, T)

    with torch.no_grad():
        sources = apply_model(model, wav_t, shifts=1, split=True, overlap=0.25, progress=False)[0]
    # sources order in htdemucs: ['drums', 'bass', 'other', 'vocals']
    idx_vocals = model.sources.index("vocals")
    idx_drums = model.sources.index("drums") if "drums" in model.sources else -1
    voc_t = sources[idx_vocals]
    acc_t = sum(
        sources[i]
        for i in range(len(model.sources))
        if i != idx_vocals and i != idx_drums
    )

    target_dir = stems_root / "htdemucs" / audio_path.stem
    target_dir.mkdir(parents=True, exist_ok=True)
    sf.write(str(vocals), voc_t.T.cpu().numpy(), sr)
    sf.write(str(no_vocals), acc_t.T.cpu().numpy(), sr)
    print(f"[1/4] Saved stems: {vocals.name}, {no_vocals.name}", flush=True)
    return vocals, no_vocals


def transcribe_piano(piano_wav: Path, out_dir: Path) -> list[dict]:
    notes_json = out_dir / "piano_notes.json"
    midi_path = out_dir / "piano.mid"
    if notes_json.exists():
        print("[2/4] Reusing existing piano_notes.json.", flush=True)
        return json.loads(notes_json.read_text(encoding="utf-8"))

    print("[2/4] Transcribing isolated piano to MIDI (piano_transcription_inference)...", flush=True)
    import urllib.request
    import librosa

    ckpt_dir = Path.home() / "piano_transcription_inference_data"
    ckpt_path = ckpt_dir / "note_F1=0.9677_pedal_F1=0.9186.pth"
    if not ckpt_path.exists() or ckpt_path.stat().st_size < 160_000_000:
        ckpt_dir.mkdir(parents=True, exist_ok=True)
        url = "https://zenodo.org/record/4034264/files/CRNN_note_F1%3D0.9677_pedal_F1%3D0.9186.pth?download=1"
        print(f"[2/4] Downloading ByteDance piano model (~165 MB) -> {ckpt_path}...", flush=True)
        urllib.request.urlretrieve(url, str(ckpt_path))
        print("[2/4] Model downloaded.", flush=True)

    os.environ["TORCH_FORCE_NO_WEIGHTS_ONLY_LOAD"] = "1"
    from piano_transcription_inference import PianoTranscription, sample_rate as pt_sr

    audio, _ = librosa.load(str(piano_wav), sr=pt_sr, mono=True)
    transcriptor = PianoTranscription(device="cpu", checkpoint_path=str(ckpt_path))
    result = transcriptor.transcribe(audio, str(midi_path))
    raw_events = result["est_note_events"]
    notes = []
    for ev in raw_events:
        pitch = int(ev["midi_note"])
        notes.append({
            "start": round(float(ev["onset_time"]), 3),
            "end": round(float(ev["offset_time"]), 3),
            "midi": pitch,
            "note": midi_to_name(pitch),
            "vel": int(ev["velocity"]),
        })
    notes.sort(key=lambda x: (x["start"], x["midi"]))
    notes_json.write_text(json.dumps(notes, indent=2), encoding="utf-8")
    print(f"[2/4] Transcribed {len(notes)} piano notes -> {midi_path.name}", flush=True)
    return notes


def transcribe_vocals(
    vocals_wav: Path,
    out_dir: Path,
    initial_prompt: str | None = None,
    language: str = "en",
) -> list[dict]:
    words_json = out_dir / "words.json"
    if words_json.exists():
        print("[3/4] Reusing existing words.json.", flush=True)
        return json.loads(words_json.read_text(encoding="utf-8"))

    model_name = "small.en" if language == "en" else "small"
    print(f"[3/4] Extracting word-level vocal timestamps (faster-whisper {model_name}, lang={language})...", flush=True)
    from faster_whisper import WhisperModel

    model = WhisperModel(model_name, device="cpu", compute_type="int8")
    segments, _ = model.transcribe(
        str(vocals_wav),
        language=language,
        word_timestamps=True,
        vad_filter=False,
        initial_prompt=initial_prompt,
    )
    words = []
    for seg in segments:
        if not seg.words:
            continue
        for w in seg.words:
            txt = w.word.strip()
            if txt:
                words.append({
                    "start": round(float(w.start), 3),
                    "end": round(float(w.end), 3),
                    "word": txt,
                })
    words_json.write_text(json.dumps(words, indent=2), encoding="utf-8")
    print(f"[3/4] Extracted {len(words)} vocal words.", flush=True)
    return words


def build_chord_slices(notes: list[dict], words: list[dict], out_dir: Path) -> None:
    print("[4/4] Building note-stack chord timeline + word alignment...", flush=True)
    # Cluster simultaneous / rolled piano strikes within 0.22s window and track sounding notes
    # Emit a harmonic snapshot at every significant bass/chord change (new bass note or >=3 new notes)
    if not notes:
        return
    max_t = max(n["end"] for n in notes)

    # First collect onset clusters (rolled chords within 0.22s)
    clusters = []
    i = 0
    while i < len(notes):
        t0 = notes[i]["start"]
        grp = [notes[i]]
        j = i + 1
        while j < len(notes) and notes[j]["start"] - t0 <= 0.22:
            grp.append(notes[j])
            j += 1
        # Also include sustained notes already ringing at t0 + 0.15
        t_probe = t0 + 0.12
        sounding = [n for n in notes if n["start"] <= t_probe + 0.12 and n["end"] >= t_probe and n["vel"] >= 28]
        # Keep only clusters with >= 3 sounding notes or a bass note (midi <= 57)
        has_bass = any(n["midi"] <= 57 and n["vel"] >= 32 for n in grp)
        if len(grp) >= 2 or has_bass:
            pitches = sorted({n["midi"] for n in sounding})
            if len(pitches) >= 2:
                # Find nearest vocal words overlapping [t0 - 0.3, t0 + 0.8]
                near_words = [
                    w["word"] for w in words
                    if w["end"] >= t0 - 0.15 and w["start"] <= t0 + 0.75
                ]
                clusters.append({
                    "time": round(t0, 2),
                    "onset_notes": [midi_to_name(m) for m in sorted({n["midi"] for n in grp})],
                    "sounding_notes": [midi_to_name(m) for m in pitches],
                    "sounding_pcs": list(dict.fromkeys(NOTE_NAMES[m % 12] for m in pitches)),
                    "bass": midi_to_name(pitches[0]),
                    "words": near_words,
                })
        i = j

    # Deduplicate consecutive identical pitch-class sets within 0.6s
    dedup = []
    for c in clusters:
        if dedup and (c["time"] - dedup[-1]["time"] < 0.55) and (c["sounding_pcs"] == dedup[-1]["sounding_pcs"]):
            continue
        dedup.append(c)

    (out_dir / "aligned_timeline.json").write_text(json.dumps(dedup, indent=2), encoding="utf-8")

    lines = []
    for c in dedup:
        mm, ss = int(c["time"]) // 60, c["time"] % 60
        w_str = " ".join(c["words"])
        lines.append(
            f"{mm}:{ss:05.2f} | bass:{c['bass']:3s} | stack:{' '.join(c['sounding_notes']):36s} | pcs:{' '.join(c['sounding_pcs']):20s} | lyric: {w_str}"
        )
    (out_dir / "aligned_timeline.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"[4/4] Wrote {len(dedup)} harmonic snapshots -> aligned_timeline.txt", flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--url", help="YouTube URL")
    parser.add_argument("--audio", help="Local audio file path (.mp3/.wav)")
    parser.add_argument("--out", required=True, help="Output working directory")
    parser.add_argument("--prompt", default=None, help="Optional lyric prompt for Whisper alignment")
    parser.add_argument("--lang", default="en", help="Whisper language code (e.g. en, ja)")
    args = parser.parse_args()

    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    ffmpeg_dir = find_ffmpeg_dir()
    if ffmpeg_dir:
        os.environ["PATH"] = ffmpeg_dir + os.pathsep + os.environ.get("PATH", "")

    if args.audio:
        audio_path = Path(args.audio)
    elif args.url:
        audio_path = download_audio(args.url, out_dir, ffmpeg_dir)
    else:
        print("Provide --audio or --url", file=sys.stderr)
        sys.exit(1)

    vocals_wav, piano_wav = separate_stems(audio_path, out_dir)
    notes = transcribe_piano(piano_wav, out_dir)
    words = transcribe_vocals(vocals_wav, out_dir, initial_prompt=args.prompt, language=args.lang)
    build_chord_slices(notes, words, out_dir)
    print("PIPELINE_COMPLETE", flush=True)


if __name__ == "__main__":
    main()
