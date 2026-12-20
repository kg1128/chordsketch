import { normalizeChordSymbol, normalizeNoteName, spellPitchClass, SpellingPreference } from './music';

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

export interface SpelledNote {
  raw: string;
  name: string;
  pc: number;
  midi: number;
}

export interface ChordLookupMatch {
  symbol: string;
  description: string;
  score: number;
  noteRoles: { note: string; degree: string }[];
  midiVoicing: number[];
}

interface ChordFormula {
  suffix: string;
  label: string;
  required: number[];
  optional?: number[];
  priority: number; // higher = cleaner / more standard
}

const CHORD_FORMULAS: ChordFormula[] = [
  // Triads & power
  { suffix: '', label: 'Major triad', required: [0, 4, 7], priority: 95 },
  { suffix: '', label: 'Major (no 5th)', required: [0, 4], priority: 68 },
  { suffix: 'm', label: 'Minor triad', required: [0, 3, 7], priority: 95 },
  { suffix: 'm', label: 'Minor (no 5th)', required: [0, 3], priority: 66 },
  { suffix: 'dim', label: 'Diminished triad', required: [0, 3, 6], priority: 90 },
  { suffix: 'aug', label: 'Augmented triad', required: [0, 4, 8], priority: 90 },
  { suffix: 'sus4', label: 'Suspended 4th', required: [0, 5, 7], priority: 88 },
  { suffix: 'sus2', label: 'Suspended 2nd', required: [0, 2, 7], priority: 87 },
  { suffix: '5', label: 'Power chord (root + 5th)', required: [0, 7], priority: 72 },

  // Sixths & Add chords
  { suffix: '6', label: 'Major 6th', required: [0, 4, 9], optional: [7], priority: 89 },
  { suffix: 'm6', label: 'Minor 6th', required: [0, 3, 9], optional: [7], priority: 89 },
  { suffix: '6/9', label: 'Major 6/9', required: [0, 4, 9, 2], optional: [7], priority: 94 },
  { suffix: 'm6/9', label: 'Minor 6/9', required: [0, 3, 9, 2], optional: [7], priority: 91 },
  { suffix: 'add9', label: 'Major add9', required: [0, 4, 2], optional: [7], priority: 86 },
  { suffix: 'm(add9)', label: 'Minor add9', required: [0, 3, 2], optional: [7], priority: 85 },
  { suffix: 'add4', label: 'Major add4', required: [0, 4, 5], optional: [7], priority: 82 },

  // Sevenths
  { suffix: 'maj7', label: 'Major 7th', required: [0, 4, 11], optional: [7], priority: 96 },
  { suffix: '7', label: 'Dominant 7th', required: [0, 4, 10], optional: [7], priority: 96 },
  { suffix: 'm7', label: 'Minor 7th', required: [0, 3, 10], optional: [7], priority: 96 },
  { suffix: 'm(maj7)', label: 'Minor-Major 7th', required: [0, 3, 11], optional: [7], priority: 94 },
  { suffix: 'm7b5', label: 'Half-diminished (m7b5)', required: [0, 3, 6, 10], priority: 96 },
  { suffix: 'dim7', label: 'Fully diminished 7th', required: [0, 3, 6, 9], priority: 95 },
  { suffix: '7sus4', label: 'Dominant 7sus4', required: [0, 5, 10], optional: [7], priority: 91 },
  { suffix: 'maj7#5', label: 'Augmented Major 7th', required: [0, 4, 8, 11], priority: 90 },
  { suffix: '7#5', label: 'Augmented Dominant (7#5 / 7b13)', required: [0, 4, 8, 10], priority: 92 },
  { suffix: '7b5', label: 'Dominant 7b5', required: [0, 4, 6, 10], priority: 90 },

  // Ninths
  { suffix: 'maj9', label: 'Major 9th', required: [0, 4, 11, 2], optional: [7], priority: 97 },
  { suffix: '9', label: 'Dominant 9th', required: [0, 4, 10, 2], optional: [7], priority: 97 },
  { suffix: 'm9', label: 'Minor 9th', required: [0, 3, 10, 2], optional: [7], priority: 97 },
  { suffix: 'm9(maj7)', label: 'Minor-Major 9th', required: [0, 3, 11, 2], optional: [7], priority: 93 },
  { suffix: '9sus4', label: 'Dominant 9sus4', required: [0, 5, 10, 2], optional: [7], priority: 93 },
  { suffix: '7b9', label: 'Dominant 7b9', required: [0, 4, 10, 1], optional: [7], priority: 94 },
  { suffix: '7#9', label: 'Dominant 7#9', required: [0, 4, 10, 3], optional: [7], priority: 94 },
  { suffix: 'm9b5', label: 'Half-diminished 9th', required: [0, 3, 6, 10, 2], priority: 93 },

  // Elevenths & Altered Dominants
  { suffix: 'm11', label: 'Minor 11th (quartal / So What)', required: [0, 3, 10, 5], optional: [7, 2], priority: 96 },
  { suffix: 'maj7#11', label: 'Lydian Major 7#11', required: [0, 4, 11, 6], optional: [7], priority: 94 },
  { suffix: 'maj9#11', label: 'Lydian Major 9#11', required: [0, 4, 11, 2, 6], optional: [7], priority: 96 },
  { suffix: '7#11', label: 'Lydian Dominant 7#11', required: [0, 4, 10, 6], optional: [7], priority: 93 },
  { suffix: '9#11', label: 'Lydian Dominant 9#11', required: [0, 4, 10, 2, 6], optional: [7], priority: 95 },
  { suffix: '11', label: 'Dominant 11th', required: [0, 10, 5], optional: [4, 7, 2], priority: 84 },
  { suffix: '7b9#5', label: 'Altered Dominant (b9, #5/b13)', required: [0, 4, 10, 1, 8], optional: [7], priority: 94 },
  { suffix: '7#9#5', label: 'Altered Dominant (#9, #5/b13)', required: [0, 4, 10, 3, 8], optional: [7], priority: 94 },
  { suffix: '7alt', label: 'Fully Altered Dominant', required: [0, 4, 10], optional: [1, 3, 6, 8], priority: 80 },

  // Thirteenths
  { suffix: 'maj13', label: 'Major 13th', required: [0, 4, 11, 9], optional: [7, 2, 6], priority: 95 },
  { suffix: '13', label: 'Dominant 13th', required: [0, 4, 10, 9], optional: [7, 2], priority: 96 },
  { suffix: '13b9', label: 'Dominant 13b9', required: [0, 4, 10, 1, 9], optional: [7], priority: 96 },
  { suffix: '13sus4', label: 'Dominant 13sus4', required: [0, 5, 10, 9], optional: [7, 2], priority: 94 },
  { suffix: 'm13', label: 'Minor 13th', required: [0, 3, 10, 9], optional: [7, 2, 5], priority: 94 },
];

function degreeNameForInterval(semitones: number, suffix: string): string {
  switch (((semitones % 12) + 12) % 12) {
    case 0:
      return '1';
    case 1:
      return 'b9';
    case 2:
      return suffix.includes('sus2') || suffix.includes('add2') ? '2' : '9';
    case 3:
      return suffix.includes('#9') || suffix.includes('alt') ? '#9' : 'b3';
    case 4:
      return '3';
    case 5:
      return suffix.includes('11') ? '11' : '4';
    case 6:
      return suffix.includes('b5') || suffix.includes('dim') ? 'b5' : '#11';
    case 7:
      return '5';
    case 8:
      return suffix.includes('aug') || suffix.includes('#5') ? '#5' : 'b13';
    case 9:
      return suffix === 'dim7' ? 'bb7' : suffix.includes('13') ? '13' : '6';
    case 10:
      return 'b7';
    case 11:
      return 'maj7';
    default:
      return '?';
  }
}

/**
 * Parses a space/comma/hyphen separated string of note names ordered from
 * BOTTOM (bass) to TOP into an ascending MIDI stack.
 * Supports e.g. "F# D A C", "Eb G Db F Bb", "Eb2 E3 G#3 B3 D#4 F#4".
 */
export function parseBottomUpNoteSequence(rawInput: string): SpelledNote[] {
  const tokens = rawInput
    .replace(/[,;|]+/g, ' ')
    .replace(/\s+-\s+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  // Also allow hyphenated note lists like "D-B-Bb-D" when every part is a valid note
  const expanded: string[] = [];
  for (const tok of tokens) {
    if (tok.includes('-') && tok.split('-').every((part) => /^[A-Ga-g][#b♯♭]?\d?$/.test(part))) {
      expanded.push(...tok.split('-'));
    } else {
      expanded.push(tok);
    }
  }

  const out: SpelledNote[] = [];
  let prevMidi: number | null = null;

  for (let idx = 0; idx < expanded.length; idx++) {
    const raw = expanded[idx];
    const m = raw.match(/^([A-Ga-g][#b♯♭]?)(-?\d)?$/);
    if (!m) continue;

    const name = normalizeNoteName(m[1]);
    const pc = NOTE_TO_PC[name];
    if (pc === undefined) continue;

    let midi: number;
    if (m[2] !== undefined) {
      const oct = parseInt(m[2], 10);
      midi = (oct + 1) * 12 + pc;
      if (prevMidi !== null && midi <= prevMidi) {
        while (midi <= prevMidi) midi += 12;
      }
    } else if (prevMidi === null) {
      // Place bass note in warm piano bass/cello octave (C2..B2 = 36..47, or F2..E3 = 41..52)
      midi = pc >= 5 ? 36 + pc : 48 + pc; // F2..E3
    } else {
      // Strictly ascending above the previous note!
      const baseOct = Math.floor(prevMidi / 12) * 12 + pc;
      midi = baseOct > prevMidi ? baseOct : baseOct + 12;
    }

    prevMidi = midi;
    out.push({ raw, name, pc, midi });
  }

  return out;
}

function matchPitchSetAgainstRoot(
  pcs: Set<number>,
  rootPc: number
): { formula: ChordFormula; score: number }[] {
  const rel = new Set<number>();
  for (const pc of pcs) {
    rel.add(((pc - rootPc) % 12 + 12) % 12);
  }
  if (!rel.has(0)) return [];

  const matches: { formula: ChordFormula; score: number }[] = [];

  for (const formula of CHORD_FORMULAS) {
    // Check all required intervals exist
    let hasAllReq = true;
    for (const r of formula.required) {
      if (!rel.has(r)) {
        hasAllReq = false;
        break;
      }
    }
    if (!hasAllReq) continue;

    // Check every present interval is either in required or optional
    const allowed = new Set([...formula.required, ...(formula.optional ?? [])]);
    let extraCount = 0;
    for (const interval of rel) {
      if (!allowed.has(interval)) {
        extraCount++;
      }
    }
    if (extraCount > 0) continue;

    // Special guard: `7alt` must have at least two altered tensions so normal `G7` doesn't match `G7alt`
    if (formula.suffix === '7alt') {
      const altCount = [1, 3, 6, 8].filter((i) => rel.has(i)).length;
      if (altCount < 2) continue;
    }

    const matchedOptional = (formula.optional ?? []).filter((o) => rel.has(o)).length;
    const score = formula.priority + matchedOptional * 1.5;
    matches.push({ formula, score });
  }

  return matches;
}

/**
 * Identifies candidate jazz/classical/pop chords from notes spelled bottom (bass) to top.
 * Respects the first note strictly as the bass note!
 */
export function identifyChordsFromNotes(
  rawInput: string,
  pref: SpellingPreference = 'flats'
): { notes: SpelledNote[]; matches: ChordLookupMatch[] } {
  const notes = parseBottomUpNoteSequence(rawInput);
  if (notes.length < 2) {
    return { notes, matches: [] };
  }

  const bass = notes[0];
  const allPcs = new Set(notes.map((n) => n.pc));
  const upperNotes = notes.slice(1);
  const upperPcs = new Set(upperNotes.map((n) => n.pc));
  const midiVoicing = notes.map((n) => n.midi);

  const candidates = new Map<string, ChordLookupMatch>();

  const addCandidate = (
    rootPc: number,
    formula: ChordFormula,
    isSlash: boolean,
    isPedalPolychord: boolean,
    rawScore: number
  ) => {
    // Use user's own root spelling if that note was explicitly typed!
    const explicitRootNote = notes.find((n) => n.pc === rootPc);
    const rootName = explicitRootNote ? explicitRootNote.name : spellPitchClass(rootPc, pref);
    const baseChord = normalizeChordSymbol(`${rootName}${formula.suffix}`);
    const symbol = isSlash ? `${baseChord}/${bass.name}` : baseChord;

    const noteRoles = notes.map((n, idx) => {
      const deg = degreeNameForInterval(n.pc - rootPc, formula.suffix);
      return {
        note: n.name,
        degree:
          idx === 0
            ? isPedalPolychord && !allPcs.has(rootPc)
              ? 'bass'
              : `${deg} (bass)`
            : deg,
      };
    });

    const description = !isSlash
      ? `${formula.label} (root position)`
      : isPedalPolychord
        ? `${formula.label} over ${bass.name} pedal bass`
        : `${formula.label} (${bass.name} in bass)`;

    const existing = candidates.get(symbol);
    if (!existing || rawScore > existing.score) {
      candidates.set(symbol, {
        symbol,
        description,
        score: rawScore,
        noteRoles,
        midiVoicing,
      });
    }
  };

  // 1. Root === Bass interpretations (highest natural priority when exact)
  const rootPositionHits = matchPitchSetAgainstRoot(allPcs, bass.pc);
  for (const hit of rootPositionHits) {
    addCandidate(bass.pc, hit.formula, false, false, hit.score + 12);
  }

  // 2. Inversion interpretations: Root !== Bass, all notes (including bass) belong to Chord(Root)
  for (let candidateRoot = 0; candidateRoot < 12; candidateRoot++) {
    if (candidateRoot === bass.pc) continue;
    if (!allPcs.has(candidateRoot)) continue;

    const invHits = matchPitchSetAgainstRoot(allPcs, candidateRoot);
    for (const hit of invHits) {
      // Boost clean triad/7th inversions (e.g. D/F#, D7/F#, Eb/G, Cm7/Eb, F/G)
      const isSimpleUpper = ['', 'm', '7', 'maj7', 'm7', 'dim', 'aug'].includes(hit.formula.suffix);
      const bonus = isSimpleUpper ? 6 : 0;
      addCandidate(candidateRoot, hit.formula, true, false, hit.score + bonus);
    }
  }

  // 3. Polychord / Pedal Bass interpretations: Upper notes (>= 3 distinct pcs) form a clean chord over foreign bass (e.g. Emaj9/Eb, F/G)
  if (upperPcs.size >= 3 && !upperPcs.has(bass.pc)) {
    for (const candidateRoot of upperPcs) {
      const polyHits = matchPitchSetAgainstRoot(upperPcs, candidateRoot);
      for (const hit of polyHits) {
        addCandidate(candidateRoot, hit.formula, true, true, hit.score + 2);
      }
    }
  }

  const sorted = [...candidates.values()].sort((a, b) => b.score - a.score).slice(0, 6);
  return { notes, matches: sorted };
}

/**
 * Generates an idiomatic solo-piano MIDI voicing (LH bass + RH voicing in middle register)
 * for any chord symbol so playback sounds warm, balanced, and musical.
 */
export function voiceChordSymbolToMidi(symbol: string): number[] {
  const s = normalizeChordSymbol(symbol);
  if (!s) return [];

  // 1. Bass-only passing chord: e.g. "/D", "/Eb", "/Bb"
  const bassOnly = s.match(/^\/([A-G][#b]?)/);
  if (bassOnly) {
    const pc = NOTE_TO_PC[bassOnly[1]];
    if (pc === undefined) return [];
    const low = pc >= 5 ? 36 + pc : 48 + pc; // F2..E3
    return [low, low + 12];
  }

  // 2. Split optional slash bass
  let mainPart = s;
  let slashBassName = '';
  const slashMatch = s.match(/^(.*)\/([A-G][#b]?)$/);
  if (slashMatch && slashMatch[1].length > 0) {
    mainPart = slashMatch[1];
    slashBassName = slashMatch[2];
  }

  const rootMatch = mainPart.match(/^([A-G][#b]?)(.*)$/);
  if (!rootMatch) return [];

  const rootPc = NOTE_TO_PC[rootMatch[1]];
  if (rootPc === undefined) return [];
  const qual = rootMatch[2];

  const bassPc = slashBassName ? (NOTE_TO_PC[slashBassName] ?? rootPc) : rootPc;
  // LH Bass in C2..B2 (36..47) or D2..Db3 (38..49)
  const bassMidi = bassPc >= 2 ? 36 + bassPc : 48 + bassPc;

  // Determine chord intervals above rootPc
  const isDim7 = /^dim7/.test(qual);
  const isHalfDim = /m7b5|m9b5/.test(qual);
  const isDim = /^dim(?!7)/.test(qual);
  const isAug = /^aug|#5/.test(qual);
  const isMinor = /^m(?!aj)/.test(qual) || isHalfDim || isDim || isDim7;
  const isSus4 = /sus4/.test(qual);
  const isSus2 = /sus2/.test(qual);
  const isPower = qual === '5';

  // Third / Sus
  let third: number | null = 4;
  if (isPower) third = null;
  else if (isSus4) third = 5;
  else if (isSus2) third = 2;
  else if (isMinor) third = 3;

  // Fifth
  let fifth: number | null = 7;
  if (isDim || isDim7 || isHalfDim || /b5/.test(qual)) fifth = 6;
  else if (isAug) fifth = 8;

  // Seventh / Sixth
  let seventh: number | null = null;
  if (isDim7) seventh = 9;
  else if (/maj7|maj9|maj11|maj13/.test(qual)) seventh = 11;
  else if (/m\(maj7\)|m9\(maj7\)/.test(qual)) seventh = 11;
  else if (/6\/9|(?<!b|#|\d)6(?!\d)/.test(qual)) seventh = 9;
  else if (/7|9|11|13/.test(qual) && !/add9|add11|add13|6\/9/.test(qual)) seventh = 10;

  // Tensions
  const tensions: number[] = [];
  if (/b9/.test(qual)) tensions.push(13);
  else if (/#9/.test(qual)) tensions.push(15);
  else if (/alt/.test(qual)) {
    fifth = 8; // b13/#5
    tensions.push(15); // #9
  } else if (/9|add9|add2|6\/9/.test(qual)) {
    tensions.push(14);
  }

  if (/#11/.test(qual)) tensions.push(18);
  else if (/11|add4/.test(qual)) tensions.push(17);

  if (/b13/.test(qual)) tensions.push(20);
  else if (/13/.test(qual)) tensions.push(21);

  // Assemble RH voicing around E3..C5 (MIDI 52..72) for warm pianist register
  const rhIntervals: number[] = [];
  // Include root in RH only on simple triads or slash polychords where bass !== root
  if (slashBassName && bassPc !== rootPc) {
    rhIntervals.push(0);
  }
  if (third !== null) rhIntervals.push(third);
  if (seventh !== null) rhIntervals.push(seventh);
  // Omit redundant P5 when 2+ tensions are present (classic jazz piano shell + extensions)
  if (fifth !== null && (fifth !== 7 || tensions.length === 0)) {
    rhIntervals.push(fifth);
  }
  rhIntervals.push(...tensions);

  if (rhIntervals.length === 0) rhIntervals.push(0, 7);

  // Place RH notes cleanly above MIDI 53 (F3)
  const rhMidis: number[] = [];
  for (const iv of rhIntervals) {
    const pc = (rootPc + iv) % 12;
    let m = 48 + pc + (iv >= 12 ? 12 : 0);
    while (m < 53) m += 12;
    while (m > 76) m -= 12;
    rhMidis.push(m);
  }

  const uniqueSortedRh = [...new Set(rhMidis)].sort((a, b) => a - b);
  return [bassMidi, ...uniqueSortedRh];
}

const MIDI_FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'] as const;
const MIDI_SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;
const DEGREE_LETTERS = 'CDEFGAB';

/** How many chord tones are spelled with the letter their degree implies (F# is the 3rd of D, Gb is not). */
function letterFitScore(symbol: string, roles: { note: string; degree: string }[]): number {
  const rootIdx = DEGREE_LETTERS.indexOf(symbol.charAt(0).toUpperCase());
  if (rootIdx < 0) return 0;
  let score = 0;
  for (const r of roles) {
    const deg = r.degree.match(/\d+/);
    const noteIdx = DEGREE_LETTERS.indexOf(r.note.charAt(0).toUpperCase());
    if (!deg || noteIdx < 0) continue;
    if ((noteIdx - rootIdx + 7) % 7 === (parseInt(deg[0], 10) - 1) % 7) score++;
  }
  return score;
}

/**
 * Turns MIDI note numbers (any order) into a bottom-up note string and chord matches,
 * choosing flats or sharps by which spelling names the best chord correctly.
 * Ties follow `pref` (sharps when `pref === 'sharps'`, flats otherwise).
 */
export function identifyChordsFromMidiNotes(
  midiNotes: number[],
  pref: SpellingPreference = 'flats'
): { noteText: string; useFlats: boolean; notes: SpelledNote[]; matches: ChordLookupMatch[] } {
  const sorted = [...new Set(midiNotes.filter((n) => Number.isFinite(n)))].sort((a, b) => a - b);
  if (sorted.length === 0) {
    return { noteText: '', useFlats: pref !== 'sharps', notes: [], matches: [] };
  }

  const buildOption = (useFlats: boolean) => {
    const pad = useFlats ? MIDI_FLAT_NAMES : MIDI_SHARP_NAMES;
    const noteText = sorted
      .map((n) => `${pad[((n % 12) + 12) % 12]}${Math.floor(n / 12) - 1}`)
      .join(' ');
    const result = identifyChordsFromNotes(noteText, pref);
    const best = result.matches[0];
    const fit = best ? letterFitScore(best.symbol, best.noteRoles) : -1;
    return { noteText, useFlats, notes: result.notes, matches: result.matches, fit };
  };

  const primary = buildOption(pref !== 'sharps');
  const alternate = buildOption(pref === 'sharps');
  const chosen = alternate.fit > primary.fit ? alternate : primary;

  return {
    noteText: chosen.noteText,
    useFlats: chosen.useFlats,
    notes: chosen.notes,
    matches: chosen.matches,
  };
}

/**
 * Computes the visible piano keyboard MIDI range for Free Play mode.
 * Defaults to C2..C7 (61 keys) and expands cleanly to include extreme notes down to A0 or up to C8.
 */
export function computeFreePlayKeyRange(activeMidis: number[]): { startMidi: number; endMidi: number } {
  let startMidi = 36; // C2
  let endMidi = 96; // C7

  if (activeMidis.length > 0) {
    const min = Math.min(...activeMidis);
    const max = Math.max(...activeMidis);
    if (min < 36) {
      startMidi = Math.max(21, Math.floor(min / 12) * 12);
    }
    if (max > 96) {
      endMidi = Math.min(108, Math.floor(max / 12) * 12 + 11);
    }
  }

  return { startMidi, endMidi };
}
