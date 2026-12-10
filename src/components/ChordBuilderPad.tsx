'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { playChordSymbolOnce } from '@/lib/audio-engine';
import { normalizeChordSymbol } from '@/lib/music';

const FLAT_ROOTS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'] as const;
const SHARP_ROOTS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

export type BaseQuality = 'maj' | 'min' | 'dim' | 'aug' | 'sus4' | 'sus2' | '5';
export type ExtensionChoice = 'none' | '6' | '6/9' | '7' | 'maj7' | '9' | 'maj9' | '11' | '13';
export type AltParam =
  | 'add2'
  | 'add4'
  | 'add9'
  | 'b5'
  | '#5'
  | 'b9'
  | '#9'
  | '#11'
  | 'b13'
  | 'alt';

const ALT_ORDER: AltParam[] = [
  'add2',
  'add4',
  'add9',
  'b5',
  '#5',
  'b9',
  '#9',
  '#11',
  'b13',
  'alt',
];

export interface DecomposedChord {
  root: string;
  bassOnly: boolean;
  quality: BaseQuality;
  extension: ExtensionChoice;
  alts: AltParam[];
  slashBass: string;
}

export function assembleChordFromParts(parts: DecomposedChord): string {
  if (!parts.root) return '';
  if (parts.bassOnly) {
    return `/${parts.root}`;
  }

  const { root, quality, extension, alts, slashBass } = parts;
  const altSet = new Set(alts);

  let body = '';

  if (quality === '5') {
    body = '5';
  } else if (quality === 'dim') {
    if (extension === '7' || extension === 'maj7') body = 'dim7';
    else if (extension === '9') body = 'dim9';
    else body = 'dim';
  } else if (quality === 'aug') {
    if (extension === 'none') body = 'aug';
    else if (extension === 'maj7') body = 'maj7#5';
    else if (extension === '7') body = '7#5';
    else if (extension === '9') body = '9#5';
    else body = `aug(${extension})`;
  } else if (quality === 'sus4' || quality === 'sus2') {
    if (extension === 'none') {
      body = quality;
    } else if (extension === '7' || extension === '9' || extension === '13') {
      body = `${extension}${quality}`;
    } else if (extension === 'maj7') {
      body = `maj7${quality}`;
    } else {
      body = `${extension}${quality}`;
    }
  } else if (quality === 'min') {
    if (extension === 'none') body = 'm';
    else if (extension === 'maj7') body = 'm(maj7)';
    else if (extension === 'maj9') body = 'm9(maj7)';
    else body = `m${extension}`;
  } else {
    // Major quality
    if (extension !== 'none') {
      body = extension;
    }
  }

  // Append alterations & added tones cleanly
  for (const alt of ALT_ORDER) {
    if (!altSet.has(alt)) continue;
    // Skip redundant #5 if already aug
    if (alt === '#5' && body.includes('#5')) continue;
    if (alt === 'alt') {
      if (body === '' || body === '7') body = '7alt';
      else if (!body.includes('alt')) body += 'alt';
      continue;
    }
    if (alt.startsWith('add')) {
      if (quality === 'min' && body === 'm') {
        body = `m(${alt})`;
      } else {
        body += alt;
      }
    } else {
      body += alt;
    }
  }

  const full = slashBass ? `${root}${body}/${slashBass}` : `${root}${body}`;
  return normalizeChordSymbol(full);
}

export function decomposeChordSymbol(rawSymbol: string): DecomposedChord {
  const s = normalizeChordSymbol(rawSymbol);
  if (!s) {
    return {
      root: 'Eb',
      bassOnly: false,
      quality: 'maj',
      extension: 'none',
      alts: [],
      slashBass: '',
    };
  }

  const bassOnlyMatch = s.match(/^\/([A-G][#b]?)$/);
  if (bassOnlyMatch) {
    return {
      root: bassOnlyMatch[1],
      bassOnly: true,
      quality: 'maj',
      extension: 'none',
      alts: [],
      slashBass: '',
    };
  }

  let main = s;
  let slashBass = '';
  const slashMatch = s.match(/^(.*)\/([A-G][#b]?)$/);
  if (slashMatch && slashMatch[1].length > 0) {
    main = slashMatch[1];
    slashBass = slashMatch[2];
  }

  const rootMatch = main.match(/^([A-G][#b]?)(.*)$/);
  if (!rootMatch) {
    return {
      root: 'C',
      bassOnly: false,
      quality: 'maj',
      extension: 'none',
      alts: [],
      slashBass,
    };
  }

  const root = rootMatch[1];
  let rem = rootMatch[2];

  let quality: BaseQuality = 'maj';
  let extension: ExtensionChoice = 'none';
  const alts: AltParam[] = [];

  if (rem === '5') {
    quality = '5';
    rem = '';
  } else if (rem.startsWith('dim7')) {
    quality = 'dim';
    extension = '7';
    rem = rem.slice(4);
  } else if (rem.startsWith('dim')) {
    quality = 'dim';
    rem = rem.slice(3);
  } else if (rem.startsWith('aug')) {
    quality = 'aug';
    rem = rem.slice(3);
  } else if (rem.includes('sus4')) {
    quality = 'sus4';
    rem = rem.replace('sus4', '');
  } else if (rem.includes('sus2')) {
    quality = 'sus2';
    rem = rem.replace('sus2', '');
  } else if (rem.startsWith('m(maj7)')) {
    quality = 'min';
    extension = 'maj7';
    rem = rem.slice(7);
  } else if (rem.startsWith('m9(maj7)')) {
    quality = 'min';
    extension = 'maj9';
    rem = rem.slice(8);
  } else if (rem.startsWith('m(add')) {
    quality = 'min';
    rem = rem.replace(/^m\((add[249])\)/, '$1');
  } else if (rem.startsWith('m') && !rem.startsWith('maj')) {
    quality = 'min';
    rem = rem.slice(1);
  }

  // Check extensions in order from longest token to shortest
  const extCandidates: ExtensionChoice[] = ['6/9', 'maj9', 'maj7', '13', '11', '9', '7', '6'];
  for (const ext of extCandidates) {
    if (rem.startsWith(ext)) {
      extension = ext;
      rem = rem.slice(ext.length);
      break;
    }
  }

  for (const alt of ALT_ORDER) {
    if (rem.includes(alt)) {
      alts.push(alt);
      rem = rem.replace(alt, '');
    }
  }

  return {
    root,
    bassOnly: false,
    quality,
    extension,
    alts,
    slashBass,
  };
}

interface ChordBuilderPadProps {
  value: string;
  preferSharps?: boolean;
  onChange: (nextSymbol: string) => void;
}

export function ChordBuilderPad({
  value,
  preferSharps = false,
  onChange,
}: ChordBuilderPadProps) {
  const [useSharps, setUseSharps] = useState(preferSharps);
  const [autoAudition, setAutoAudition] = useState(true);
  const [showSlashRow, setShowSlashRow] = useState(false);

  const parsed = useMemo(() => decomposeChordSymbol(value), [value]);

  useEffect(() => {
    if (parsed.slashBass) setShowSlashRow(true);
  }, [parsed.slashBass]);

  const notePalette = useSharps ? SHARP_ROOTS : FLAT_ROOTS;

  const applyChange = (nextParts: DecomposedChord) => {
    const built = assembleChordFromParts(nextParts);
    onChange(built);
    if (autoAudition && built) {
      playChordSymbolOnce(built, 1.15);
    }
  };

  const toggleAlt = (alt: AltParam) => {
    const exists = parsed.alts.includes(alt);
    const nextAlts = exists
      ? parsed.alts.filter((a) => a !== alt)
      : [...parsed.alts, alt];
    applyChange({ ...parsed, bassOnly: false, alts: nextAlts });
  };

  return (
    <div data-testid="chord-builder-pad" className="space-y-2.5 pt-1">
      {/* Row 1: Root Note Picker + Accidental Flip + Bass-Only + Audio Toggle */}
      <div>
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-bold tracking-wide text-stone-500 uppercase">
            1. Root Note
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setUseSharps((v) => !v)}
              className="rounded border border-stone-200 bg-stone-50 px-2 py-0.5 text-[11px] font-semibold text-stone-700 hover:bg-stone-100"
            >
              Spell: {useSharps ? '♯ Sharps' : '♭ Flats'}
            </button>
            <button
              type="button"
              onClick={() =>
                applyChange({
                  ...parsed,
                  bassOnly: !parsed.bassOnly,
                })
              }
              className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${
                parsed.bassOnly
                  ? 'border-indigo-600 bg-indigo-600 text-white'
                  : 'border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100'
              }`}
            >
              Bass Only (/X)
            </button>
            <button
              type="button"
              onClick={() => setAutoAudition((v) => !v)}
              title="Toggle piano preview when tapping chord buttons"
              className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium ${
                autoAudition
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-stone-200 bg-stone-50 text-stone-500'
              }`}
            >
              {autoAudition ? <Volume2 className="h-3 w-3" /> : <VolumeX className="h-3 w-3" />}
              <span>Preview</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-6 gap-1 sm:grid-cols-12">
          {notePalette.map((note) => {
            const isCurrentRoot =
              value.trim() !== '' &&
              (parsed.root === note ||
                (note === 'Db' && parsed.root === 'C#') ||
                (note === 'C#' && parsed.root === 'Db') ||
                (note === 'Eb' && parsed.root === 'D#') ||
                (note === 'D#' && parsed.root === 'Eb') ||
                (note === 'Gb' && parsed.root === 'F#') ||
                (note === 'F#' && parsed.root === 'Gb') ||
                (note === 'Ab' && parsed.root === 'G#') ||
                (note === 'G#' && parsed.root === 'Ab') ||
                (note === 'Bb' && parsed.root === 'A#') ||
                (note === 'A#' && parsed.root === 'Bb'));
            const isAccidental = note.length > 1;

            return (
              <button
                key={note}
                type="button"
                data-testid={`builder-root-${note}`}
                onClick={() => applyChange({ ...parsed, root: note })}
                className={`cs-mono rounded-md py-1.5 text-center text-xs font-bold transition-colors ${
                  isCurrentRoot
                    ? 'bg-indigo-600 text-white shadow-xs ring-2 ring-indigo-300'
                    : isAccidental
                      ? 'border border-stone-300 bg-stone-800 text-stone-100 hover:bg-stone-700'
                      : 'border border-stone-300 bg-white text-stone-900 hover:bg-indigo-50'
                }`}
              >
                {note}
              </button>
            );
          })}
        </div>
      </div>

      {/* Rows 2-5 hidden if Bass Only (/X) is active */}
      {!parsed.bassOnly && (
        <>
          {/* Row 2: Triad / Quality */}
          <div>
            <span className="mb-1 block text-[11px] font-bold tracking-wide text-stone-500 uppercase">
              2. Quality (Maj / min / dim / aug / sus)
            </span>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'maj', label: 'Maj' },
                  { id: 'min', label: 'min (m)' },
                  { id: 'dim', label: 'dim (°)' },
                  { id: 'aug', label: 'aug (+)' },
                  { id: 'sus4', label: 'sus4' },
                  { id: 'sus2', label: 'sus2' },
                  { id: '5', label: '5 (no 3rd)' },
                ] as { id: BaseQuality; label: string }[]
              ).map((q) => {
                const active = value.trim() !== '' && parsed.quality === q.id;
                return (
                  <button
                    key={q.id}
                    type="button"
                    data-testid={`builder-qual-${q.id}`}
                    onClick={() =>
                      applyChange({
                        ...parsed,
                        root: parsed.root || 'Eb',
                        quality: q.id,
                      })
                    }
                    className={`rounded-md border px-2.5 py-1 text-xs font-semibold ${
                      active
                        ? 'border-indigo-600 bg-indigo-600 text-white'
                        : 'border-stone-200 bg-stone-50 text-stone-800 hover:bg-stone-200/70'
                    }`}
                  >
                    {q.label}
                  </button>
                );
              })}

              {/* 1-tap shortcut for half-diminished m7b5 */}
              <button
                type="button"
                data-testid="builder-preset-m7b5"
                onClick={() =>
                  applyChange({
                    ...parsed,
                    root: parsed.root || 'D',
                    quality: 'min',
                    extension: '7',
                    alts: parsed.alts.includes('b5') ? parsed.alts : [...parsed.alts, 'b5'],
                  })
                }
                className={`rounded-md border px-2.5 py-1 text-xs font-semibold ${
                  parsed.quality === 'min' &&
                  parsed.extension === '7' &&
                  parsed.alts.includes('b5')
                    ? 'border-indigo-600 bg-indigo-600 text-white'
                    : 'border-amber-200 bg-amber-50/70 text-amber-950 hover:bg-amber-100'
                }`}
              >
                m7b5 (ø)
              </button>
            </div>
          </div>

          {/* Row 3: 6th / 7th / Upper Extensions */}
          <div>
            <span className="mb-1 block text-[11px] font-bold tracking-wide text-stone-500 uppercase">
              3. 6th / 7th / Extension
            </span>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'none', label: 'Triad' },
                  { id: '6', label: '6' },
                  { id: '6/9', label: '6/9' },
                  { id: '7', label: '7' },
                  { id: 'maj7', label: 'maj7' },
                  { id: '9', label: '9' },
                  { id: 'maj9', label: 'maj9' },
                  { id: '11', label: '11' },
                  { id: '13', label: '13' },
                ] as { id: ExtensionChoice; label: string }[]
              ).map((ext) => {
                const active = value.trim() !== '' && parsed.extension === ext.id;
                return (
                  <button
                    key={ext.id}
                    type="button"
                    data-testid={`builder-ext-${ext.id}`}
                    onClick={() =>
                      applyChange({
                        ...parsed,
                        root: parsed.root || 'Eb',
                        extension: ext.id,
                      })
                    }
                    className={`cs-mono rounded-md border px-2.5 py-1 text-xs font-bold ${
                      active
                        ? 'border-indigo-600 bg-indigo-600 text-white'
                        : 'border-stone-200 bg-white text-stone-800 hover:bg-stone-100'
                    }`}
                  >
                    {ext.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Row 4: Added Tones & Alterations */}
          <div>
            <div className="mb-1 flex items-center justify-between">
              <span className="text-[11px] font-bold tracking-wide text-stone-500 uppercase">
                4. Added Tones &amp; Alterations (Multi-Select)
              </span>
              <button
                type="button"
                onClick={() => setShowSlashRow((v) => !v)}
                className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                  parsed.slashBass
                    ? 'bg-indigo-100 text-indigo-900'
                    : 'text-indigo-700 hover:bg-indigo-50'
                }`}
              >
                {parsed.slashBass
                  ? `Slash Bass: /${parsed.slashBass} (Change)`
                  : '+ Add /Slash Bass'}
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {ALT_ORDER.map((alt) => {
                const active = parsed.alts.includes(alt);
                return (
                  <button
                    key={alt}
                    type="button"
                    data-testid={`builder-alt-${alt}`}
                    onClick={() => toggleAlt(alt)}
                    className={`cs-mono rounded-md border px-2 py-1 text-xs font-semibold ${
                      active
                        ? 'border-amber-600 bg-amber-600 text-white'
                        : 'border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-200/70'
                    }`}
                  >
                    {alt}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Row 5: Optional Slash Bass Picker */}
          {showSlashRow && (
            <div className="rounded-md border border-stone-200 bg-stone-50/80 p-2">
              <div className="mb-1 flex items-center justify-between">
                <span className="text-[11px] font-bold text-stone-600 uppercase">
                  5. Slash Bass Note (/{parsed.slashBass || 'none'})
                </span>
                {parsed.slashBass && (
                  <button
                    type="button"
                    onClick={() => applyChange({ ...parsed, slashBass: '' })}
                    className="text-[11px] font-semibold text-rose-600 hover:underline"
                  >
                    Clear /Bass
                  </button>
                )}
              </div>
              <div className="grid grid-cols-6 gap-1 sm:grid-cols-12">
                {notePalette.map((bNote) => {
                  const isSlash = parsed.slashBass === bNote;
                  return (
                    <button
                      key={bNote}
                      type="button"
                      onClick={() =>
                        applyChange({
                          ...parsed,
                          slashBass: isSlash ? '' : bNote,
                        })
                      }
                      className={`cs-mono rounded py-1 text-center text-xs font-bold ${
                        isSlash
                          ? 'bg-stone-900 text-white'
                          : 'border border-stone-200 bg-white text-stone-800 hover:bg-indigo-50'
                      }`}
                    >
                      /{bNote}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
