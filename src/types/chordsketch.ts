export interface Song {
  id: string;
  title: string;
  subtitle?: string;        // e.g. "(TERRA BEATA)"
  key: string;              // e.g. "Eb Major"
  timeSignature: string;    // e.g. "4/4 (pickup on beat 4)"
  bpm?: number;             // Playback tempo (default 76)
  updatedAt: string;
  passes: Pass[];           // e.g. Pass 1, Pass 2, or Base vs. Var 2
  footnotes: Footnote[];
}

export interface Pass {
  id: string;
  label: string;            // e.g. "PASS 1 - Eb MAJOR"
  keyOverride?: string;     // Optional per-pass key tag, e.g. "C Major"
  sections: Section[];
}

export interface Section {
  id: string;
  label: string;            // e.g. "VERSE", "REFRAIN"
  lines: LyricLine[];
}

export interface LyricLine {
  id: string;
  lineNumber?: string;      // e.g. "Line 1"
  lyrics: string;           // e.g. "This is my Fa-ther's world, And to my lis-tening ears,"
  chords: ChordAnchor[];
  /** Option 1: Optional stacked 2nd/Alt chord row above the main chords over the same lyrics */
  hasAltLane?: boolean;
  altLabel?: string;        // Defaults to "Alt"
  altChords?: ChordAnchor[];
}

export interface ChordAnchor {
  id: string;
  symbol: string;           // e.g. "Abmaj9", "Dm7b5", "Ebm(maj7)", "/Eb"
  /** Option 2: Optional Real-Book style stacked substitute chord above this chord, e.g. "Db9#11" */
  altSymbol?: string;
  charIndex: number;        // 0-based index in `lyrics` where the chord lands
  isPassing?: boolean;      // Renders subtle cue or "(passing)" tag
  isHold?: boolean;         // Renders "(hold...)"
  footnoteRef?: string;     // e.g. "*", "**"
  /** Personal performance note shown right on the sheet under this line (not in the footer) */
  sheetNote?: string;
  /** Optional exact recording onset time in seconds (from audio/MIDI transcription) */
  timeSec?: number;
  /** Optional exact chord hold duration in seconds */
  durationSec?: number;
  /** Optional exact transcribed MIDI pitches (bottom-to-top) for authentic playback */
  midiVoicing?: number[];
}

export interface Footnote {
  marker: string;           // e.g. "*"
  text: string;             // e.g. "D/F# = F# bass, RH: D-B-Bb-D -> G7"
}

export interface SongSnapshot {
  id: string;
  songId: string;
  createdAt: string;
  reason: string;
  song: Song;
}
