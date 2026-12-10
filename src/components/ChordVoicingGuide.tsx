'use client';

import React, { useMemo } from 'react';
import { Volume2 } from 'lucide-react';
import { playMidiVoicing, playSingleMidiNote } from '@/lib/audio-engine';
import { voiceChordSymbolToMidi } from '@/lib/chord-voicer-and-lookup';

const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'] as const;
const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;
const BLACK_PCS = new Set([1, 3, 6, 8, 10]);

function shouldUseFlatsForChord(symbol: string, fallbackFlats: boolean): boolean {
  if (!symbol) return fallbackFlats;
  if (symbol.includes('b')) return true;
  if (symbol.includes('#')) return false;
  const rootMatch = symbol.match(/^([A-G])/);
  if (!rootMatch) return fallbackFlats;
  const r = rootMatch[1];
  if (r === 'F') return true;
  if (r === 'C' && /^Cm/.test(symbol)) return true;
  if (r === 'G' && /^Gm/.test(symbol)) return true;
  if (r === 'D' && /^Dm/.test(symbol)) return true;
  return fallbackFlats;
}

function midiToLabel(midi: number, useFlats: boolean): string {
  const names = useFlats ? FLAT_NAMES : SHARP_NAMES;
  const pc = ((midi % 12) + 12) % 12;
  const oct = Math.floor(midi / 12) - 1;
  return `${names[pc]}${oct}`;
}

function midiToPcLabel(midi: number, useFlats: boolean): string {
  const names = useFlats ? FLAT_NAMES : SHARP_NAMES;
  return names[((midi % 12) + 12) % 12];
}

interface ChordVoicingGuideProps {
  symbol: string;
  recordedMidiVoicing?: number[];
  defaultPreferFlats?: boolean;
}

export function ChordVoicingGuide({
  symbol,
  recordedMidiVoicing,
  defaultPreferFlats = true,
}: ChordVoicingGuideProps) {
  const useFlats = useMemo(
    () => shouldUseFlatsForChord(symbol, defaultPreferFlats),
    [symbol, defaultPreferFlats]
  );

  const { midis, isRecorded } = useMemo(() => {
    if (recordedMidiVoicing && recordedMidiVoicing.length > 0) {
      return {
        midis: [...new Set(recordedMidiVoicing)].sort((a, b) => a - b),
        isRecorded: true,
      };
    }
    const auto = voiceChordSymbolToMidi(symbol);
    return { midis: auto, isRecorded: false };
  }, [symbol, recordedMidiVoicing]);

  if (midis.length === 0) return null;

  // Split into LH (bass + optional low fifth/octave <= MIDI 52 when >=4 notes) and RH
  const lhCount =
    midis.length >= 4 && midis[1] <= 52 && midis[1] - midis[0] <= 12 ? 2 : 1;
  const lhMidis = midis.slice(0, lhCount);
  const rhMidis = midis.slice(lhCount);
  const lhSet = new Set(lhMidis);
  const rhSet = new Set(rhMidis);

  // Build keyboard range spanning full octaves (C..B) covering all active notes (at least 2 octaves)
  const minMidi = midis[0];
  const maxMidi = midis[midis.length - 1];
  const startC = Math.max(24, Math.floor(minMidi / 12) * 12);
  let endB = Math.min(95, Math.floor(maxMidi / 12) * 12 + 11);
  if (endB - startC < 23) {
    endB = Math.min(95, startC + 23);
  }

  const whiteKeys: number[] = [];
  const blackKeys: { midi: number; leftWhiteIndex: number }[] = [];
  let whiteIdx = 0;

  for (let m = startC; m <= endB; m++) {
    const pc = m % 12;
    if (BLACK_PCS.has(pc)) {
      blackKeys.push({ midi: m, leftWhiteIndex: whiteIdx - 1 });
    } else {
      whiteKeys.push(m);
      whiteIdx++;
    }
  }

  const totalWhites = whiteKeys.length;

  return (
    <div
      data-testid="chord-voicing-guide"
      className="flex flex-col gap-2 rounded-lg border border-indigo-200/90 bg-white/95 px-2.5 py-2 shadow-2xs"
    >
      {/* Text Note Breakdown (LH / RH bottom-to-top) */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-[10px] font-bold tracking-wider text-stone-500 uppercase">
            Play
          </span>
          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
            LH
          </span>
          {lhMidis.map((m) => (
            <button
              key={`lh-${m}`}
              type="button"
              onClick={() => playSingleMidiNote(m, 0.9)}
              title={`Click to hear ${midiToLabel(m, useFlats)}`}
              className="cs-mono rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[11px] font-bold text-amber-950 hover:bg-amber-200"
            >
              {midiToLabel(m, useFlats)}
            </button>
          ))}

          {rhMidis.length > 0 && (
            <>
              <span className="ml-1 rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-900">
                RH
              </span>
              {rhMidis.map((m) => (
                <button
                  key={`rh-${m}`}
                  type="button"
                  onClick={() => playSingleMidiNote(m, 0.9)}
                  title={`Click to hear ${midiToLabel(m, useFlats)}`}
                  className="cs-mono rounded border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[11px] font-bold text-indigo-950 hover:bg-indigo-200"
                >
                  {midiToLabel(m, useFlats)}
                </button>
              ))}
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <span
            className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
              isRecorded
                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                : 'bg-stone-100 text-stone-600'
            }`}
          >
            {isRecorded ? 'Recorded MIDI' : 'Suggested Voicing'}
          </span>
          <button
            type="button"
            onClick={() => playMidiVoicing(midis, 1.4, 24)}
            title="Roll these exact notes bottom-to-top"
            className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
          >
            <Volume2 className="h-3 w-3" />
            <span>Roll</span>
          </button>
        </div>
      </div>

      {/* Interactive Mini Piano Keyboard */}
      <div className="relative h-14 w-full max-w-xl select-none overflow-hidden rounded border border-stone-300 bg-stone-200">
        {/* White Keys */}
        <div className="flex h-full w-full">
          {whiteKeys.map((m) => {
            const isLh = lhSet.has(m);
            const isRh = rhSet.has(m);
            const isC = m % 12 === 0;
            return (
              <button
                key={`wk-${m}`}
                type="button"
                onClick={() => playSingleMidiNote(m, 0.9)}
                title={midiToLabel(m, useFlats)}
                className={`relative flex flex-1 flex-col items-center justify-end border-r border-stone-300 pb-1 text-[9px] font-bold transition-colors last:border-r-0 ${
                  isLh
                    ? 'bg-amber-400 text-amber-950 hover:bg-amber-500'
                    : isRh
                      ? 'bg-indigo-500 text-white hover:bg-indigo-600'
                      : 'bg-white text-stone-400 hover:bg-stone-100'
                }`}
              >
                {isLh || isRh ? (
                  <span>{midiToPcLabel(m, useFlats)}</span>
                ) : isC ? (
                  <span className="text-[8px] font-normal text-stone-300">
                    C{Math.floor(m / 12) - 1}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        {/* Black Keys */}
        {blackKeys.map(({ midi, leftWhiteIndex }) => {
          const isLh = lhSet.has(midi);
          const isRh = rhSet.has(midi);
          const widthPct = (100 / totalWhites) * 0.64;
          const leftPct = ((leftWhiteIndex + 1) / totalWhites) * 100 - widthPct / 2;
          return (
            <button
              key={`bk-${midi}`}
              type="button"
              onClick={() => playSingleMidiNote(midi, 0.9)}
              title={midiToLabel(midi, useFlats)}
              style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
              className={`absolute top-0 z-10 flex h-[60%] flex-col items-center justify-end rounded-b pb-0.5 text-[8px] font-bold shadow-xs transition-colors ${
                isLh
                  ? 'bg-amber-500 text-white ring-1 ring-amber-200 hover:bg-amber-600'
                  : isRh
                    ? 'bg-indigo-600 text-white ring-1 ring-indigo-200 hover:bg-indigo-700'
                    : 'bg-stone-900 text-stone-500 hover:bg-stone-700'
              }`}
            >
              {isLh || isRh ? <span>{midiToPcLabel(midi, useFlats)}</span> : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}
