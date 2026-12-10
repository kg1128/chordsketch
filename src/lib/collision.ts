import { ChordAnchor } from '@/types/chordsketch';

export interface PositionedChord {
  chord: ChordAnchor;
  /** Exact 0-based character column where the chord anchors in the lyrics */
  anchorCh: number;
  /** Visual horizontal column (in `ch` units) after collision resolution */
  displayCh: number;
  /** Estimated visual width in `ch` units including tags & breathing room */
  widthCh: number;
  /** True when shifted right to avoid overlapping a preceding long chord, or closely packed */
  isDisplaced: boolean;
  /** Show vertical/angled tick down to exact target syllable when displaced or adjacent within 2ch */
  showLeaderTick: boolean;
}

export function estimateChordWidthCh(chord: ChordAnchor): number {
  let mainLen = chord.symbol.length;
  if (chord.footnoteRef) {
    mainLen += chord.footnoteRef.length + 0.4;
  }
  if (chord.isPassing) {
    mainLen += 5.5;
  }
  if (chord.isHold) {
    mainLen += 6.5;
  }
  const altLen = chord.altSymbol ? chord.altSymbol.length + 2.2 : 0; // "[Db9#11]" stacked above
  return Math.max(2, mainLen, altLen) + 1.25;
}

/**
 * Sorts chords by `charIndex` and computes collision-free horizontal positions (`displayCh`)
 * while preserving exact `anchorCh` for leader ticks down to the target character.
 */
export function computeChordLayout(chords: ChordAnchor[]): PositionedChord[] {
  const sorted = [...chords].sort((a, b) => a.charIndex - b.charIndex || a.id.localeCompare(b.id));
  const result: PositionedChord[] = [];

  let cursorRightCh = -Infinity;

  for (let i = 0; i < sorted.length; i++) {
    const chord = sorted[i];
    const anchorCh = Math.max(0, chord.charIndex);
    const widthCh = estimateChordWidthCh(chord);
    const displayCh = anchorCh < cursorRightCh ? Number(cursorRightCh.toFixed(2)) : anchorCh;
    const isDisplaced = displayCh - anchorCh > 0.15;

    const prev = result[i - 1];
    const next = sorted[i + 1];
    const closeToPrev = prev !== undefined && anchorCh - prev.anchorCh < prev.widthCh + 1.5;
    const closeToNext = next !== undefined && next.charIndex - anchorCh < widthCh + 1.5;

    result.push({
      chord,
      anchorCh,
      displayCh,
      widthCh,
      isDisplaced,
      showLeaderTick: isDisplaced || closeToPrev || closeToNext || chord.symbol.length >= 6,
    });

    cursorRightCh = displayCh + widthCh;
  }

  return result;
}

export function getLineColumnCount(
  lyrics: string,
  chords: ChordAnchor[],
  extraTrailingCols = 10,
  altChords?: ChordAnchor[]
): number {
  const positionedMain = computeChordLayout(chords);
  const positionedAlt = altChords && altChords.length > 0 ? computeChordLayout(altChords) : [];

  const maxMainRight = positionedMain.reduce(
    (max, item) => Math.max(max, Math.ceil(item.displayCh + item.widthCh), item.anchorCh + 4),
    0
  );
  const maxAltRight = positionedAlt.reduce(
    (max, item) => Math.max(max, Math.ceil(item.displayCh + item.widthCh), item.anchorCh + 4),
    0
  );

  return Math.max(lyrics.length + extraTrailingCols, maxMainRight + 4, maxAltRight + 4, 24);
}
