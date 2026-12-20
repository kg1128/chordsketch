'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Copy, Eraser, Trash2, Volume2, VolumeX } from 'lucide-react';
import { playMidiVoicing, playSingleMidiNote, startLiveMidiNote } from '@/lib/audio-engine';
import {
  computeFreePlayKeyRange,
  identifyChordsFromMidiNotes,
} from '@/lib/chord-voicer-and-lookup';
import { getSpellingPreferenceForKey } from '@/lib/music';
import { useMidiChordCapture } from '@/lib/use-midi-chord-capture';

const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'] as const;
const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;
const BLACK_PCS = new Set([1, 3, 6, 8, 10]);

type SpellingMode = 'auto' | 'flats' | 'sharps';

interface TrailItem {
  id: string;
  symbol: string;
  midis: number[];
}

interface FreePlayPanelProps {
  songKey: string;
}

function midiToPcLabel(midi: number, useFlats: boolean): string {
  const names = useFlats ? FLAT_NAMES : SHARP_NAMES;
  return names[((midi % 12) + 12) % 12];
}

function midiToFullLabel(midi: number, useFlats: boolean): string {
  return `${midiToPcLabel(midi, useFlats)}${Math.floor(midi / 12) - 1}`;
}

export function FreePlayPanel({ songKey }: FreePlayPanelProps) {
  const [spellingMode, setSpellingMode] = useState<SpellingMode>('auto');
  const [useSustainPedal, setUseSustainPedal] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [manualMidis, setManualMidis] = useState<number[]>([]);
  const [previewItem, setPreviewItem] = useState<{ symbol: string; midis: number[] } | null>(null);
  const [trail, setTrail] = useState<TrailItem[]>([]);
  const [copiedText, setCopiedText] = useState<string | null>(null);

  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;

  const liveVoicesRef = useRef<Map<number, () => void>>(new Map());

  const stopAllLiveVoices = () => {
    liveVoicesRef.current.forEach((stop) => stop());
    liveVoicesRef.current.clear();
  };

  useEffect(() => {
    if (!soundEnabled) {
      stopAllLiveVoices();
    }
  }, [soundEnabled]);

  useEffect(() => {
    return () => {
      stopAllLiveVoices();
    };
  }, []);

  const midi = useMidiChordCapture(true, {
    useSustainPedal,
    onNoteOn: (note, vel) => {
      setManualMidis((prev) => (prev.length > 0 ? [] : prev));
      setPreviewItem((prev) => (prev !== null ? null : prev));
      if (soundEnabledRef.current) {
        const prevStop = liveVoicesRef.current.get(note);
        if (prevStop) prevStop();
        const stop = startLiveMidiNote(note, Math.max(0.25, vel));
        liveVoicesRef.current.set(note, stop);
      }
    },
    onNoteOff: (note) => {
      const stop = liveVoicesRef.current.get(note);
      if (stop) {
        stop();
        liveVoicesRef.current.delete(note);
      }
    },
  });

  const pref = useMemo(
    () => (spellingMode === 'auto' ? getSpellingPreferenceForKey(songKey) : spellingMode),
    [spellingMode, songKey]
  );

  let displayMidis: number[];
  let liveHeldSet: Set<number>;
  let modeBadge: string;

  if (previewItem) {
    displayMidis = previewItem.midis;
    liveHeldSet = new Set<number>();
    modeBadge = 'From Trail';
  } else if (manualMidis.length > 0) {
    displayMidis = manualMidis;
    liveHeldSet = new Set<number>(manualMidis);
    modeBadge = 'Clicked Keys';
  } else {
    displayMidis = midi.captured;
    liveHeldSet = new Set<number>(midi.held);
    modeBadge =
      midi.heldCount > 0 ? 'Live' : midi.captured.length > 0 ? 'Last Played' : 'Ready';
  }

  const { notes, matches, useFlats } = useMemo(
    () => identifyChordsFromMidiNotes(displayMidis, pref),
    [displayMidis, pref]
  );

  const bestMatch = matches[0] ?? null;

  // Record played MIDI chords into the progression trail
  useEffect(() => {
    if (previewItem || manualMidis.length > 0) return;
    if (midi.captured.length < 2 || !bestMatch) return;

    const capturedCopy = [...midi.captured];
    const symbol = bestMatch.symbol;
    const keySig = capturedCopy.join(',');

    const commit = () => {
      setTrail((prev) => {
        const last = prev[prev.length - 1];
        if (last && last.symbol === symbol && last.midis.join(',') === keySig) {
          return prev;
        }
        const next: TrailItem = {
          id: `tr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          symbol,
          midis: capturedCopy,
        };
        return [...prev, next].slice(-16);
      });
    };

    if (midi.heldCount === 0) {
      commit();
      return;
    }

    const timer = setTimeout(commit, 260);
    return () => clearTimeout(timer);
  }, [midi.captured, midi.heldCount, bestMatch, previewItem, manualMidis.length]);

  const { startMidi, endMidi } = useMemo(
    () => computeFreePlayKeyRange(displayMidis),
    [displayMidis]
  );

  const { whiteKeys, blackKeys } = useMemo(() => {
    const whites: number[] = [];
    const blacks: { midi: number; leftWhiteIndex: number }[] = [];
    let whiteIdx = 0;
    for (let m = startMidi; m <= endMidi; m++) {
      if (BLACK_PCS.has(m % 12)) {
        blacks.push({ midi: m, leftWhiteIndex: whiteIdx - 1 });
      } else {
        whites.push(m);
        whiteIdx++;
      }
    }
    return { whiteKeys: whites, blackKeys: blacks };
  }, [startMidi, endMidi]);

  const playedSet = useMemo(() => new Set(displayMidis), [displayMidis]);
  const bassMidi = displayMidis.length > 0 ? displayMidis[0] : null;
  const totalWhites = whiteKeys.length;

  const copyTextSafe = async (text: string, tag?: string) => {
    if (!text) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      setCopiedText(tag ?? text);
      setTimeout(() => setCopiedText(null), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleToggleKey = (m: number) => {
    playSingleMidiNote(m, 0.9);
    setPreviewItem(null);
    setManualMidis((prev) =>
      prev.includes(m) ? prev.filter((x) => x !== m) : [...prev, m].sort((a, b) => a - b)
    );
  };

  const handleClearActive = () => {
    stopAllLiveVoices();
    midi.clear();
    setManualMidis([]);
    setPreviewItem(null);
  };

  const shortKey = songKey.replace(' Major', '');
  const copyValue = bestMatch
    ? bestMatch.symbol
    : notes.map((n) => `${n.name}${Math.floor(n.midi / 12) - 1}`).join(' ');

  return (
    <div data-testid="free-play-panel" className="space-y-4 print:hidden">
      {/* Top Status & Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-stone-200 bg-white px-4 py-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span
            className={`h-2.5 w-2.5 rounded-full ${
              midi.status === 'ready'
                ? midi.heldCount > 0
                  ? 'animate-pulse bg-emerald-500'
                  : 'bg-emerald-400'
                : 'bg-amber-400'
            }`}
          />
          <span className="text-stone-700">
            {midi.status === 'connecting' && 'Connecting to MIDI…'}
            {midi.status === 'ready' && (
              <>
                MIDI ready: <strong>{midi.deviceNames.join(', ')}</strong>
              </>
            )}
            {midi.status === 'no-devices' &&
              'No MIDI keyboard found. Plug in your MIDI keyboard and close sforzando/Polyphone if open, or click keys below to test.'}
            {midi.status === 'unsupported' &&
              'This browser has no Web MIDI. Use Chrome or Edge, or click keys below to test.'}
            {midi.status === 'denied' &&
              'MIDI access was blocked. Allow MIDI for this site in the address bar, then reload.'}
          </span>

          {midi.sustainDown && (
            <span className="rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 text-[10px] font-bold tracking-wide text-amber-900 uppercase">
              Pedal
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div
            role="group"
            aria-label="Note spelling mode"
            className="inline-flex rounded-md border border-stone-200 bg-stone-50 p-0.5 text-[11px]"
          >
            {(
              [
                { id: 'auto', label: `Key (${shortKey})` },
                { id: 'flats', label: 'Flats' },
                { id: 'sharps', label: 'Sharps' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSpellingMode(opt.id)}
                className={`rounded px-2 py-0.5 font-semibold transition-colors ${
                  spellingMode === opt.id
                    ? 'bg-stone-900 text-white'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setUseSustainPedal((v) => !v)}
            title="Include sustain pedal (CC64) in held notes"
            className={`rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors ${
              useSustainPedal
                ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                : 'border-stone-200 bg-white text-stone-500 hover:bg-stone-50'
            }`}
          >
            Pedal: {useSustainPedal ? 'On' : 'Off'}
          </button>

          <button
            type="button"
            onClick={() => setSoundEnabled((v) => !v)}
            title="Play browser piano synth audio when playing MIDI"
            className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors ${
              soundEnabled
                ? 'border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                : 'border-stone-200 bg-white text-stone-500 hover:bg-stone-50'
            }`}
          >
            {soundEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
            <span>Sound</span>
          </button>

          <button
            type="button"
            onClick={handleClearActive}
            disabled={displayMidis.length === 0}
            className="inline-flex items-center gap-1 rounded-md border border-stone-200 bg-white px-2.5 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-100 disabled:opacity-40"
          >
            <Eraser className="h-3.5 w-3.5" />
            <span>Clear</span>
          </button>
        </div>
      </div>

      {/* Hero Chord Readout Card */}
      <div className="rounded-xl border border-stone-200 bg-white px-5 py-5 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="mb-1.5 flex flex-wrap items-center gap-2">
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wider uppercase ${
                  modeBadge === 'Live'
                    ? 'bg-emerald-100 text-emerald-800'
                    : modeBadge === 'From Trail'
                      ? 'bg-violet-100 text-violet-800'
                      : modeBadge === 'Clicked Keys'
                        ? 'bg-indigo-100 text-indigo-800'
                        : 'bg-stone-100 text-stone-600'
                }`}
              >
                {modeBadge}
              </span>
              {bestMatch && (
                <span className="text-xs font-medium text-stone-500">{bestMatch.description}</span>
              )}
              {!bestMatch && notes.length === 1 && (
                <span className="text-xs font-medium text-stone-500">Single note</span>
              )}
              {!bestMatch && notes.length >= 2 && (
                <span className="text-xs font-medium text-amber-700">
                  {notes.length} notes played
                </span>
              )}
            </div>

            <div
              data-testid="free-play-chord-symbol"
              className={`cs-mono font-extrabold tracking-tight ${
                bestMatch
                  ? 'text-5xl text-stone-950 sm:text-6xl'
                  : notes.length === 1
                    ? 'text-5xl text-stone-900 sm:text-6xl'
                    : 'text-3xl text-stone-400 sm:text-4xl'
              }`}
            >
              {bestMatch
                ? bestMatch.symbol
                : notes.length === 1
                  ? `${notes[0].name}${Math.floor(notes[0].midi / 12) - 1}`
                  : notes.length >= 2
                    ? 'No standard match'
                    : 'Play MIDI keys...'}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={displayMidis.length === 0}
              onClick={() => playMidiVoicing(displayMidis, 1.4, 18)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white shadow-2xs hover:bg-emerald-700 disabled:opacity-40"
            >
              <Volume2 className="h-4 w-4" />
              <span>Hear Voicing</span>
            </button>
            <button
              type="button"
              disabled={!copyValue}
              onClick={() => copyTextSafe(copyValue, 'hero')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-stone-900 px-3 py-2 text-xs font-bold text-white hover:bg-stone-800 disabled:opacity-40"
            >
              <Copy className="h-4 w-4" />
              <span>{copiedText === 'hero' ? 'Copied!' : 'Copy'}</span>
            </button>
          </div>
        </div>

        {/* Played Notes Bottom-to-Top Stack */}
        <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-stone-100 pt-3 text-xs">
          <span className="mr-1 text-[11px] font-bold tracking-wider text-stone-500 uppercase">
            Notes
          </span>
          {notes.length === 0 ? (
            <span className="text-stone-400">
              Press keys on your MIDI keyboard or click the piano below.
            </span>
          ) : (
            notes.map((n, idx) => {
              const label = midiToFullLabel(n.midi, useFlats);
              const pcLabel = midiToPcLabel(n.midi, useFlats);
              const role = bestMatch?.noteRoles.find(
                (r) => r.note === n.name || r.note === pcLabel
              );
              const isBass = idx === 0;
              return (
                <React.Fragment key={`${n.midi}-${idx}`}>
                  <button
                    type="button"
                    onClick={() => playSingleMidiNote(n.midi, 0.9)}
                    title={`Click to hear ${label}`}
                    className={`cs-mono inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-bold transition-colors ${
                      isBass
                        ? 'border border-amber-300 bg-amber-100 text-amber-950 hover:bg-amber-200'
                        : 'border border-indigo-200 bg-indigo-50 text-indigo-950 hover:bg-indigo-100'
                    }`}
                  >
                    <span>{isBass ? `Bass: ${label}` : label}</span>
                    {role && (
                      <span
                        className={`rounded px-1 py-0.2 text-[10px] font-semibold ${
                          isBass
                            ? 'bg-amber-200/80 text-amber-950'
                            : 'bg-indigo-100 text-indigo-700'
                        }`}
                      >
                        {role.degree}
                      </span>
                    )}
                  </button>
                  {idx < notes.length - 1 && <span className="text-stone-300">→</span>}
                </React.Fragment>
              );
            })
          )}
        </div>

        {/* Runner-up Matches */}
        {matches.length > 1 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs">
            <span className="mr-1 text-[11px] font-semibold text-stone-500">Also matches:</span>
            {matches.slice(1, 4).map((m) => (
              <button
                key={m.symbol}
                type="button"
                onClick={() => copyTextSafe(m.symbol, `alt-${m.symbol}`)}
                title={`${m.description} (click to copy)`}
                className="cs-mono rounded-md border border-stone-200 bg-stone-50 px-2 py-0.5 text-xs font-bold text-stone-800 hover:border-indigo-300 hover:bg-indigo-50"
              >
                {copiedText === `alt-${m.symbol}` ? `Copied ${m.symbol}` : m.symbol}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Full Interactive Piano Keyboard */}
      <div className="rounded-xl border border-stone-200 bg-white p-3 shadow-xs sm:p-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-500">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5 font-semibold text-stone-700">
              <span className="inline-block h-2.5 w-2.5 rounded-xs bg-amber-400 ring-1 ring-amber-500/40" />
              Bass Note
            </span>
            <span className="inline-flex items-center gap-1.5 font-semibold text-stone-700">
              <span className="inline-block h-2.5 w-2.5 rounded-xs bg-indigo-500 ring-1 ring-indigo-600/40" />
              Upper Notes
            </span>
            <span>Dimmed = held from last chord. Click any key to test.</span>
          </div>
          <span className="cs-mono text-[10px] font-semibold text-stone-400">
            {midiToFullLabel(startMidi, useFlats)} – {midiToFullLabel(endMidi, useFlats)}
          </span>
        </div>

        <div className="overflow-x-auto pb-1">
          <div
            data-testid="free-play-keyboard"
            className="relative h-36 w-full min-w-[680px] select-none overflow-hidden rounded-lg border border-stone-300 bg-stone-200 sm:h-44"
          >
            {/* White Keys */}
            <div className="flex h-full w-full">
              {whiteKeys.map((m) => {
                const isPlayed = playedSet.has(m);
                const isBass = bassMidi !== null && m === bassMidi;
                const isLive = liveHeldSet.has(m);
                const isC = m % 12 === 0;
                const isMiddleC = m === 60;

                let colorClass = 'bg-white text-stone-400 hover:bg-stone-50';
                if (isBass && isLive) {
                  colorClass = 'bg-amber-400 text-amber-950 hover:bg-amber-500';
                } else if (isBass && isPlayed) {
                  colorClass = 'bg-amber-200 text-amber-950 hover:bg-amber-300';
                } else if (isPlayed && isLive) {
                  colorClass = 'bg-indigo-500 text-white hover:bg-indigo-600';
                } else if (isPlayed) {
                  colorClass = 'bg-indigo-200 text-indigo-950 hover:bg-indigo-300';
                }

                return (
                  <button
                    key={`wk-${m}`}
                    type="button"
                    data-midi={m}
                    onClick={() => handleToggleKey(m)}
                    title={midiToFullLabel(m, useFlats)}
                    className={`relative flex flex-1 flex-col items-center justify-end border-r border-stone-300 pb-1.5 text-[9px] font-bold transition-colors last:border-r-0 ${colorClass}`}
                  >
                    {isPlayed ? (
                      <span className="leading-none">{midiToPcLabel(m, useFlats)}</span>
                    ) : isC ? (
                      <span
                        className={`text-[9px] leading-none ${
                          isMiddleC ? 'font-bold text-indigo-500' : 'font-normal text-stone-300'
                        }`}
                      >
                        C{Math.floor(m / 12) - 1}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>

            {/* Black Keys */}
            {blackKeys.map(({ midi: m, leftWhiteIndex }) => {
              const isPlayed = playedSet.has(m);
              const isBass = bassMidi !== null && m === bassMidi;
              const isLive = liveHeldSet.has(m);
              const widthPct = (100 / totalWhites) * 0.64;
              const leftPct = ((leftWhiteIndex + 1) / totalWhites) * 100 - widthPct / 2;

              let colorClass = 'bg-stone-900 text-stone-500 hover:bg-stone-700';
              if (isBass && isLive) {
                colorClass = 'bg-amber-500 text-white ring-2 ring-amber-200 hover:bg-amber-600';
              } else if (isBass && isPlayed) {
                colorClass = 'bg-amber-700 text-amber-100 ring-1 ring-amber-300 hover:bg-amber-600';
              } else if (isPlayed && isLive) {
                colorClass = 'bg-indigo-600 text-white ring-2 ring-indigo-200 hover:bg-indigo-700';
              } else if (isPlayed) {
                colorClass = 'bg-indigo-800 text-indigo-100 ring-1 ring-indigo-300 hover:bg-indigo-700';
              }

              return (
                <button
                  key={`bk-${m}`}
                  type="button"
                  data-midi={m}
                  onClick={() => handleToggleKey(m)}
                  title={midiToFullLabel(m, useFlats)}
                  style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                  className={`absolute top-0 z-10 flex h-[60%] flex-col items-center justify-end rounded-b-sm pb-1 text-[8px] font-bold shadow-xs transition-colors ${colorClass}`}
                >
                  {isPlayed ? (
                    <span className="leading-none">{midiToPcLabel(m, useFlats)}</span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Recent Chord Trail */}
      <div className="rounded-xl border border-stone-200 bg-white px-4 py-3 shadow-xs">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-bold tracking-wider text-stone-600 uppercase">
            Recent Chords {trail.length > 0 ? `(${trail.length})` : ''}
          </h3>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={trail.length === 0}
              onClick={() =>
                copyTextSafe(trail.map((item) => item.symbol).join(' -> '), 'trail')
              }
              className="inline-flex items-center gap-1 rounded border border-stone-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-stone-700 hover:bg-stone-100 disabled:opacity-40"
            >
              <Copy className="h-3 w-3" />
              <span>{copiedText === 'trail' ? 'Copied!' : 'Copy Progression'}</span>
            </button>
            <button
              type="button"
              disabled={trail.length === 0}
              onClick={() => {
                setTrail([]);
                setPreviewItem(null);
              }}
              className="inline-flex items-center gap-1 rounded border border-stone-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-stone-600 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-40"
            >
              <Trash2 className="h-3 w-3" />
              <span>Clear Trail</span>
            </button>
          </div>
        </div>

        {trail.length === 0 ? (
          <p className="text-xs text-stone-400">
            Chords played on your MIDI keyboard appear here. Click any chord to hear and highlight it.
          </p>
        ) : (
          <div className="flex flex-wrap items-center gap-1.5">
            {trail.map((item, idx) => {
              const isSelected =
                previewItem !== null &&
                previewItem.symbol === item.symbol &&
                previewItem.midis.join(',') === item.midis.join(',');
              return (
                <React.Fragment key={item.id}>
                  <button
                    type="button"
                    onClick={() => {
                      playMidiVoicing(item.midis, 1.3, 18);
                      setManualMidis([]);
                      setPreviewItem({ symbol: item.symbol, midis: item.midis });
                    }}
                    title="Click to replay and highlight on keyboard"
                    className={`cs-mono rounded-md border px-2.5 py-1 text-xs font-bold transition-colors ${
                      isSelected
                        ? 'border-violet-400 bg-violet-600 text-white'
                        : 'border-stone-200 bg-stone-50 text-stone-800 hover:border-indigo-300 hover:bg-indigo-50'
                    }`}
                  >
                    {item.symbol}
                  </button>
                  {idx < trail.length - 1 && <span className="text-stone-300">→</span>}
                </React.Fragment>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
