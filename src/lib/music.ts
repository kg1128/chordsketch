import { ChordAnchor, Pass, Song } from '@/types/chordsketch';

const NOTE_TO_PC: Record<string, number> = {
  C: 0,
  'B#': 0,
  'C#': 1,
  Db: 1,
  D: 2,
  'D#': 3,
  Eb: 3,
  E: 4,
  Fb: 4,
  F: 5,
  'E#': 5,
  'F#': 6,
  Gb: 6,
  G: 7,
  'G#': 8,
  Ab: 8,
  A: 9,
  'A#': 10,
  Bb: 10,
  B: 11,
  Cb: 11,
};

const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const JAZZ_C_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

export const COMMON_KEYS = [
  'C Major',
  'Db Major',
  'D Major',
  'Eb Major',
  'E Major',
  'F Major',
  'Gb Major',
  'G Major',
  'Ab Major',
  'A Major',
  'Bb Major',
  'B Major',
  'A Minor',
  'C Minor',
  'D Minor',
  'E Minor',
  'F Minor',
  'G Minor',
] as const;

export type SpellingPreference = 'flats' | 'sharps' | 'jazz-c';

export function getSpellingPreferenceForKey(keyLabel: string): SpellingPreference {
  const cleaned = keyLabel.trim();
  const m = cleaned.match(/^([A-Ga-g][#b♯♭]?)\s*(.*)$/);
  if (!m) return 'flats';
  const root = normalizeNoteName(m[1]);
  const mode = m[2].toLowerCase();
  const isMinor = mode.includes('min') || mode === 'm';

  if (!isMinor) {
    if (root === 'C') return 'jazz-c';
    if (['F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb', 'Cb'].includes(root)) return 'flats';
    return 'sharps';
  } else {
    if (root === 'A') return 'jazz-c';
    if (['D', 'G', 'C', 'F', 'Bb', 'Eb'].includes(root)) return 'flats';
    return 'sharps';
  }
}

export function parseKeyRootPc(keyLabel: string): { pc: number; isMinor: boolean; suffix: string } | null {
  const m = keyLabel.trim().match(/^([A-Ga-g][#b♯♭]?)(.*)$/);
  if (!m) return null;
  const note = normalizeNoteName(m[1]);
  const pc = NOTE_TO_PC[note];
  if (pc === undefined) return null;
  const suffix = m[2] || ' Major';
  const isMinor = suffix.toLowerCase().includes('min') || suffix.trim() === 'm';
  return { pc, isMinor, suffix };
}

export function normalizeNoteName(raw: string): string {
  const s = raw.trim().replace(/♯/g, '#').replace(/♭/g, 'b');
  if (!s) return s;
  const letter = s[0].toUpperCase();
  const acc = s.slice(1);
  if (acc === '#' || acc === 'b') return `${letter}${acc}`;
  return letter;
}

export interface ParsedChordInput {
  symbol: string;
  isPassing?: boolean;
  isHold?: boolean;
}

function normalizeQualityBody(body: string): string {
  let q = body
    .replace(/♯/g, '#')
    .replace(/♭/g, 'b')
    .replace(/Δ/g, 'maj')
    .replace(/\^/g, 'maj')
    .replace(/ø7?/g, 'm7b5')
    .replace(/°7/g, 'dim7')
    .replace(/°/g, 'dim');

  // CM7, AbM9, Ebma7 -> Cmaj7, Abmaj9, Ebmaj7
  q = q.replace(/^(?:M|ma|Maj)(?=\d|$|\()/g, 'maj');
  // D-7b5, C-7, Eb-(maj7) -> Dm7b5, Cm7, Ebm(maj7)
  q = q.replace(/^-(?=\d|$|\()/g, 'm');
  q = q.replace(/^min(?=\d|$|\()/gi, 'm');
  // o7 -> dim7
  q = q.replace(/^o7$/g, 'dim7').replace(/^o$/g, 'dim');
  // Inside parens: m(M7) -> m(maj7)
  q = q.replace(/\((?:M|ma|Maj)7\)/g, '(maj7)');
  // Trailing bare sus -> sus4 (keep sus2 / sus4 intact)
  q = q.replace(/sus$/i, 'sus4');

  return q;
}

/**
 * Smart Music Parser:
 * Normalizes flat/sharp shorthands (bb -> Bb, maj7, m7b5, dim7, 9sus4,
 * slash chords d/f# -> D/F#, 6/9 chords, and bass-only passing chords /eb -> /Eb).
 * Also extracts inline (passing)/(p) and (hold)/(h) flags if typed.
 */
export function parseChordInput(raw: string): ParsedChordInput {
  let text = raw.trim();
  let isPassing: boolean | undefined;
  let isHold: boolean | undefined;

  // Extract inline flags if present
  if (/\((?:passing|pass|p)\)/i.test(text)) {
    isPassing = true;
    text = text.replace(/\s*\((?:passing|pass|p)\)\s*/gi, '').trim();
  }
  if (/\((?:hold\.{0,3}|h)\)/i.test(text)) {
    isHold = true;
    text = text.replace(/\s*\((?:hold\.{0,3}|h)\)\s*/gi, '').trim();
  }

  const symbol = normalizeChordSymbol(text);
  return {
    symbol,
    ...(isPassing !== undefined ? { isPassing } : {}),
    ...(isHold !== undefined ? { isHold } : {}),
  };
}

export function normalizeChordSymbol(raw: string): string {
  const s = raw.trim().replace(/♯/g, '#').replace(/♭/g, 'b');
  if (!s) return '';

  // 1. Bass-only passing chord: e.g. "/eb", "/f#", "/bb"
  const bassOnlyMatch = s.match(/^\/([A-Ga-g][#b]?)(.*)$/);
  if (bassOnlyMatch) {
    const bass = normalizeNoteName(bassOnlyMatch[1]);
    const rest = bassOnlyMatch[2].trim();
    return `/${bass}${rest}`;
  }

  // 2. Check for trailing slash bass note "/[A-G][#b]?" (does NOT match "6/9" because '9' is a digit!)
  let mainPart = s;
  let slashBass = '';
  const slashMatch = s.match(/^(.*)\/([A-Ga-g][#b]?)$/);
  if (slashMatch && slashMatch[1].length > 0) {
    mainPart = slashMatch[1];
    slashBass = normalizeNoteName(slashMatch[2]);
  }

  // 3. Parse root + accidental + quality body
  const rootMatch = mainPart.match(/^([A-Ga-g])([#b]?)(.*)$/);
  if (!rootMatch) {
    return slashBass ? `${mainPart}/${slashBass}` : mainPart;
  }

  const rootLetter = rootMatch[1].toUpperCase();
  const accidental = rootMatch[2];
  const body = normalizeQualityBody(rootMatch[3]);
  const normalizedMain = `${rootLetter}${accidental}${body}`;

  return slashBass ? `${normalizedMain}/${slashBass}` : normalizedMain;
}

export function spellPitchClass(pc: number, pref: SpellingPreference): string {
  const idx = ((pc % 12) + 12) % 12;
  if (pref === 'sharps') return SHARP_NAMES[idx];
  if (pref === 'jazz-c') return JAZZ_C_NAMES[idx];
  return FLAT_NAMES[idx];
}

/**
 * Transposes a single chord symbol by `semitones`, preserving all chord qualities,
 * tensions, alterations (e.g. m7b5, 7#9, maj9#11, 6/9), slash bass inversions,
 * and bass-only passing chords (/Eb).
 */
export function transposeChordSymbol(
  symbol: string,
  semitones: number,
  pref: SpellingPreference = 'flats'
): string {
  const delta = ((semitones % 12) + 12) % 12;
  if (delta === 0 && symbol) return normalizeChordSymbol(symbol);
  const s = normalizeChordSymbol(symbol);
  if (!s) return s;

  // Bass-only slash chord: /Eb
  const bassOnly = s.match(/^\/([A-G][#b]?)(.*)$/);
  if (bassOnly) {
    const pc = NOTE_TO_PC[bassOnly[1]];
    if (pc === undefined) return s;
    return `/${spellPitchClass(pc + delta, pref)}${bassOnly[2]}`;
  }

  // Split optional slash bass
  let mainPart = s;
  let slashBass = '';
  const slashMatch = s.match(/^(.*)\/([A-G][#b]?)$/);
  if (slashMatch && slashMatch[1].length > 0) {
    mainPart = slashMatch[1];
    slashBass = slashMatch[2];
  }

  const rootMatch = mainPart.match(/^([A-G][#b]?)(.*)$/);
  if (!rootMatch) return s;

  const rootPc = NOTE_TO_PC[rootMatch[1]];
  if (rootPc === undefined) return s;

  const quality = rootMatch[2];
  const newRootPc = (rootPc + delta) % 12;
  const newRoot = spellPitchClass(newRootPc, pref);

  if (!slashBass) {
    return `${newRoot}${quality}`;
  }

  const bassPc = NOTE_TO_PC[slashBass];
  if (bassPc === undefined) {
    return `${newRoot}${quality}/${slashBass}`;
  }

  const newBassPc = (bassPc + delta) % 12;
  // Enharmonic intelligence for first-inversion sharp-side major/dominant chords (e.g. B/D# instead of B/Eb, E/G# instead of E/Ab)
  const isMinorOrDim = /^m(?!aj)|^dim/i.test(quality);
  let bassPref: SpellingPreference = pref;
  if (!isMinorOrDim && ['B', 'E', 'A', 'D', 'G', 'F#', 'C#'].includes(newRoot)) {
    const interval = (newBassPc - newRootPc + 12) % 12;
    if (interval === 4 || interval === 11) {
      bassPref = 'sharps';
    }
  }

  const newBass = spellPitchClass(newBassPc, bassPref);
  return `${newRoot}${quality}/${newBass}`;
}

export function transposeKeyLabel(keyLabel: string, semitones: number, targetPref?: SpellingPreference): string {
  const parsed = parseKeyRootPc(keyLabel);
  if (!parsed) return keyLabel;
  const newPc = ((parsed.pc + semitones) % 12 + 12) % 12;
  // Choose natural key signature name (e.g. Eb Major, Ab Major, Db Major, Bb Major, F Major, G Major, D Major, A Major, E Major, B Major)
  const majorKeyNames = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
  const minorKeyNames = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];
  const rootName = targetPref
    ? spellPitchClass(newPc, targetPref)
    : parsed.isMinor
      ? minorKeyNames[newPc]
      : majorKeyNames[newPc];
  return `${rootName}${parsed.suffix}`;
}

export function semitonesBetweenKeys(fromKey: string, toKey: string): number {
  const a = parseKeyRootPc(fromKey);
  const b = parseKeyRootPc(toKey);
  if (!a || !b) return 0;
  let diff = b.pc - a.pc;
  if (diff > 6) diff -= 12;
  if (diff < -6) diff += 12;
  return diff;
}

function transposeAnchor(ch: ChordAnchor, semitones: number, pref: SpellingPreference): ChordAnchor {
  return {
    ...ch,
    symbol: transposeChordSymbol(ch.symbol, semitones, pref),
    ...(ch.altSymbol
      ? { altSymbol: transposeChordSymbol(ch.altSymbol, semitones, pref) }
      : {}),
  };
}

export function transposePassChords(pass: Pass, semitones: number, targetKeyLabel?: string): Pass {
  const nextKey = targetKeyLabel ?? (pass.keyOverride ? transposeKeyLabel(pass.keyOverride, semitones) : undefined);
  const pref = getSpellingPreferenceForKey(nextKey || 'Eb Major');

  return {
    ...pass,
    keyOverride: nextKey,
    sections: pass.sections.map((sec) => ({
      ...sec,
      lines: sec.lines.map((line) => ({
        ...line,
        chords: line.chords.map((ch) => transposeAnchor(ch, semitones, pref)),
        ...(line.altChords
          ? { altChords: line.altChords.map((ch) => transposeAnchor(ch, semitones, pref)) }
          : {}),
      })),
    })),
  };
}

export function transposeSong(song: Song, semitones: number, targetKeyLabel?: string): Song {
  const newKey = targetKeyLabel ?? transposeKeyLabel(song.key, semitones);
  const pref = getSpellingPreferenceForKey(newKey);

  return {
    ...song,
    key: newKey,
    updatedAt: new Date().toISOString(),
    passes: song.passes.map((pass) => ({
      ...pass,
      keyOverride: pass.keyOverride ? transposeKeyLabel(pass.keyOverride, semitones) : undefined,
      sections: pass.sections.map((sec) => ({
        ...sec,
        lines: sec.lines.map((line) => ({
          ...line,
          chords: line.chords.map((ch: ChordAnchor) => transposeAnchor(ch, semitones, pref)),
          ...(line.altChords
            ? { altChords: line.altChords.map((ch: ChordAnchor) => transposeAnchor(ch, semitones, pref)) }
            : {}),
        })),
      })),
    })),
  };
}

/**
 * Finds all natural syllable / word landing positions in a lyric line
 * (start of words and characters immediately after '-' hyphens).
 */
export function getSyllableStops(lyrics: string): number[] {
  const stops: number[] = [];
  for (let i = 0; i < lyrics.length; i++) {
    const ch = lyrics[i];
    if (/\s/.test(ch) || ch === '-') continue;
    if (i === 0 || /\s/.test(lyrics[i - 1]) || lyrics[i - 1] === '-') {
      stops.push(i);
    }
  }
  return stops;
}

export function nextSyllableIndex(lyrics: string, currentIndex: number, direction: 1 | -1 = 1): number {
  const stops = getSyllableStops(lyrics);
  if (direction === 1) {
    const next = stops.find((idx) => idx > currentIndex);
    if (next !== undefined) return next;
    // Past end of lyrics: advance by 4 columns for trailing passing chords
    return Math.max(lyrics.length + 2, currentIndex + 4);
  } else {
    for (let i = stops.length - 1; i >= 0; i--) {
      if (stops[i] < currentIndex) return stops[i];
    }
    return Math.max(0, currentIndex - 4);
  }
}
