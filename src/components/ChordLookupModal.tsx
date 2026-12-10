'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Delete, Eraser, Piano, Play, Search, Volume2, X } from 'lucide-react';
import { playChordSymbolOnce, playMidiVoicing, playSingleMidiNote } from '@/lib/audio-engine';
import { identifyChordsFromNotes } from '@/lib/chord-voicer-and-lookup';
import { getSpellingPreferenceForKey, type SpellingPreference } from '@/lib/music';
import { useMidiChordCapture } from '@/lib/use-midi-chord-capture';

const FLAT_PAD = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'] as const;
const SHARP_PAD = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

const LETTERS = 'CDEFGAB';

/** How many chord tones are spelled with the letter their degree implies (F# is the 3rd of D, Gb is not). */
function letterFitScore(symbol: string, roles: { note: string; degree: string }[]): number {
  const rootIdx = LETTERS.indexOf(symbol.charAt(0).toUpperCase());
  if (rootIdx < 0) return 0;
  let score = 0;
  for (const r of roles) {
    const deg = r.degree.match(/\d+/);
    const noteIdx = LETTERS.indexOf(r.note.charAt(0).toUpperCase());
    if (!deg || noteIdx < 0) continue;
    if ((noteIdx - rootIdx + 7) % 7 === (parseInt(deg[0], 10) - 1) % 7) score++;
  }
  return score;
}

/**
 * Turns MIDI note numbers (low to high) into a bottom-up note string, choosing
 * flats or sharps by which spelling names the best chord correctly. Ties go to the song key.
 */
function spellMidiNotes(midiNotes: number[], pref: SpellingPreference): string {
  const spell = (pad: readonly string[]) =>
    midiNotes.map((n) => `${pad[n % 12]}${Math.floor(n / 12) - 1}`).join(' ');
  const options = (pref === 'sharps' ? [SHARP_PAD, FLAT_PAD] : [FLAT_PAD, SHARP_PAD]).map(
    (pad) => {
      const text = spell(pad);
      const best = identifyChordsFromNotes(text, pref).matches[0];
      return { text, fit: best ? letterFitScore(best.symbol, best.noteRoles) : -1 };
    }
  );
  return options[1].fit > options[0].fit ? options[1].text : options[0].text;
}

interface ChordLookupPanelProps {
  songKey: string;
  onSelectChord?: (symbol: string) => void;
  selectButtonLabel?: string;
  /** 'spell' = tap/type notes; 'midi' = notes come from a connected MIDI keyboard */
  source?: 'spell' | 'midi';
}

export function ChordLookupPanel({
  songKey,
  onSelectChord,
  selectButtonLabel = 'Use Chord',
  source = 'spell',
}: ChordLookupPanelProps) {
  const isMidi = source === 'midi';
  const [noteInput, setNoteInput] = useState(isMidi ? '' : 'F# D A C');
  const [useSharps, setUseSharps] = useState(false);
  const [copiedSymbol, setCopiedSymbol] = useState<string | null>(null);

  const pref = getSpellingPreferenceForKey(songKey);
  const { notes, matches } = useMemo(
    () => identifyChordsFromNotes(noteInput, pref),
    [noteInput, pref]
  );

  const padNotes = useSharps ? SHARP_PAD : FLAT_PAD;

  const midi = useMidiChordCapture(isMidi);
  useEffect(() => {
    if (!isMidi || midi.captured.length === 0) return;
    setNoteInput(spellMidiNotes(midi.captured, pref));
  }, [isMidi, midi.captured, pref]);

  const appendNoteFromPad = (noteName: string) => {
    const nextText = noteInput.trim() ? `${noteInput.trim()} ${noteName}` : noteName;
    setNoteInput(nextText);
    const updated = identifyChordsFromNotes(nextText, pref);
    const last = updated.notes[updated.notes.length - 1];
    if (last) {
      playSingleMidiNote(last.midi, 0.75);
    }
  };

  const popLastNote = () => {
    const parts = noteInput.trim().split(/\s+/).filter(Boolean);
    parts.pop();
    setNoteInput(parts.join(' '));
  };

  const copyTextSafe = async (sym: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(sym);
      } else {
        const ta = document.createElement('textarea');
        ta.value = sym;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      setCopiedSymbol(sym);
      setTimeout(() => setCopiedSymbol(null), 1500);
    } catch {
      // ignore
    }
  };

  return (
    <div data-testid="chord-lookup-panel" className="space-y-3">
      {/* MIDI keyboard input */}
      {isMidi && (
        <div
          data-testid="midi-capture-status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-stone-200 bg-white px-2.5 py-2 text-xs"
        >
          <div className="flex items-center gap-2">
            <span
              className={`h-2 w-2 rounded-full ${
                midi.status === 'ready'
                  ? midi.heldCount > 0
                    ? 'bg-emerald-500'
                    : 'bg-emerald-300'
                  : 'bg-amber-400'
              }`}
            />
            <span className="text-stone-700">
              {midi.status === 'connecting' && 'Connecting to MIDI…'}
              {midi.status === 'ready' && (
                <>
                  Play a chord on <strong>{midi.deviceNames.join(', ')}</strong>. Notes held
                  together are captured; let go and it stays here.
                </>
              )}
              {midi.status === 'no-devices' &&
                'No MIDI keyboard found. Plug it in, and close any other app using it (sforzando, Polyphone).'}
              {midi.status === 'unsupported' &&
                'This browser has no Web MIDI. Use Chrome or Edge.'}
              {midi.status === 'denied' &&
                'MIDI access was blocked. Allow MIDI for this site in the address bar, then reopen.'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              midi.clear();
              setNoteInput('');
            }}
            disabled={!noteInput.trim()}
            className="inline-flex items-center gap-1 rounded border border-stone-200 bg-white px-2 py-0.5 text-[11px] font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-40"
          >
            <Eraser className="h-3 w-3" />
            <span>Clear</span>
          </button>
        </div>
      )}

      {/* Tap Note Pad (Bottom Bass -> Upward) */}
      {!isMidi && (
      <div>
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-stone-700">
            Spell notes from <strong className="text-indigo-700">bottom (bass)</strong> upward:
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setUseSharps((v) => !v)}
              className="rounded border border-stone-200 bg-stone-50 px-2 py-0.5 text-[11px] font-semibold text-stone-700 hover:bg-stone-100"
            >
              Pad: {useSharps ? '♯ Sharps' : '♭ Flats'}
            </button>
            <button
              type="button"
              onClick={popLastNote}
              disabled={!noteInput.trim()}
              className="inline-flex items-center gap-1 rounded border border-stone-200 bg-white px-2 py-0.5 text-[11px] font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-40"
            >
              <Delete className="h-3 w-3" />
              <span>Undo Note</span>
            </button>
            <button
              type="button"
              onClick={() => setNoteInput('')}
              disabled={!noteInput.trim()}
              className="inline-flex items-center gap-1 rounded border border-stone-200 bg-white px-2 py-0.5 text-[11px] font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-40"
            >
              <Eraser className="h-3 w-3" />
              <span>Clear</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-6 gap-1 sm:grid-cols-12">
          {padNotes.map((n) => {
            const isBlack = n.length > 1;
            return (
              <button
                key={n}
                type="button"
                onClick={() => appendNoteFromPad(n)}
                className={`cs-mono rounded-md py-1.5 text-center text-xs font-bold transition-colors ${
                  isBlack
                    ? 'bg-stone-800 text-white hover:bg-stone-700'
                    : 'border border-stone-300 bg-white text-stone-900 hover:bg-indigo-50'
                }`}
              >
                {n}
              </button>
            );
          })}
        </div>
      </div>
      )}

      {/* Synced Text Input + Play Exact Spelled Voicing */}
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          data-testid="chord-lookup-input"
          value={noteInput}
          onChange={(e) => setNoteInput(e.target.value)}
          placeholder="Type or tap notes bottom-up, e.g. F# D A C or Eb G Db F Bb"
          className="cs-mono min-w-[200px] flex-1 rounded-md border border-stone-300 px-3 py-1.5 text-sm font-semibold text-stone-900 focus:border-indigo-600 focus:outline-none"
        />
        <button
          type="button"
          disabled={notes.length === 0}
          onClick={() => playMidiVoicing(notes.map((n) => n.midi), 1.5)}
          className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-40"
        >
          <Play className="h-3.5 w-3.5 fill-current" />
          <span>Play My Voicing</span>
        </button>
      </div>

      {/* Visual Bottom-to-Top Pitch Stack */}
      {notes.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-md bg-stone-100/90 px-2.5 py-1.5 text-xs">
          <span className="font-semibold text-stone-500">Voicing stack:</span>
          {notes.map((n, idx) => {
            const octave = Math.floor(n.midi / 12) - 1;
            return (
              <React.Fragment key={`${n.name}-${idx}`}>
                <button
                  type="button"
                  onClick={() => playSingleMidiNote(n.midi, 0.8)}
                  className={`cs-mono rounded px-1.5 py-0.5 font-bold ${
                    idx === 0
                      ? 'bg-indigo-600 text-white'
                      : 'bg-white text-stone-800 shadow-2xs hover:bg-indigo-50'
                  }`}
                >
                  {idx === 0 ? `Bass: ${n.name}${octave}` : `${n.name}${octave}`}
                </button>
                {idx < notes.length - 1 && <span className="text-stone-400">→</span>}
              </React.Fragment>
            );
          })}
        </div>
      )}

      {/* Example Quick Chips */}
      {!isMidi && (
      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-stone-500">
        <span>Try:</span>
        {[
          { label: 'F# D A C', notes: 'F# D A C' },
          { label: 'Eb G Db F Bb', notes: 'Eb G Db F Bb' },
          { label: 'Eb E G# B D# F#', notes: 'Eb E G# B D# F#' },
          { label: 'E A D G B (So What)', notes: 'E A D G B' },
          { label: 'G F B Eb', notes: 'G F B Eb' },
        ].map((ex) => (
          <button
            key={ex.notes}
            type="button"
            onClick={() => setNoteInput(ex.notes)}
            className="rounded border border-stone-200 bg-stone-50 px-2 py-0.5 font-mono text-stone-700 hover:bg-stone-200/60"
          >
            {ex.label}
          </button>
        ))}
      </div>
      )}

      {/* Identified Chord Results */}
      <div className="space-y-2">
        {notes.length < 2 ? (
          <p className="rounded-lg border border-dashed border-stone-200 py-4 text-center text-xs text-stone-500">
            {isMidi
              ? 'Play at least 2 notes together on your MIDI keyboard.'
              : 'Enter at least 2 notes from lowest (bass) to highest to identify the chord.'}
          </p>
        ) : matches.length === 0 ? (
          <p className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-3 text-xs text-amber-900">
            No standard single chord matched all {notes.length} pitch classes at once — try removing passing melody tones or click <strong>Play My Voicing</strong> to audition the cluster.
          </p>
        ) : (
          matches.map((m, idx) => (
            <div
              key={m.symbol}
              data-testid={`lookup-match-${idx}`}
              className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2.5 ${
                idx === 0
                  ? 'border-indigo-300 bg-indigo-50/50'
                  : 'border-stone-200 bg-white'
              }`}
            >
              <div className="min-w-0">
                <div className="flex items-baseline gap-2">
                  <span className="cs-mono text-base font-extrabold text-stone-950">
                    {m.symbol}
                  </span>
                  {idx === 0 && (
                    <span className="rounded bg-indigo-600 px-1.5 py-0.5 text-[10px] font-bold text-white uppercase">
                      Best Match
                    </span>
                  )}
                  <span className="text-xs text-stone-600">{m.description}</span>
                </div>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {m.noteRoles.map((nr, i) => (
                    <span
                      key={i}
                      className="cs-mono rounded bg-stone-100 px-1.5 py-0.5 text-[11px] text-stone-700"
                    >
                      <strong>{nr.note}</strong>={nr.degree}
                    </span>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => playChordSymbolOnce(m.symbol, 1.35)}
                  title="Hear standard voicing"
                  className="inline-flex items-center gap-1 rounded border border-stone-300 bg-white px-2.5 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-100"
                >
                  <Volume2 className="h-3.5 w-3.5 text-emerald-600" />
                  <span>Hear</span>
                </button>

                {onSelectChord ? (
                  <button
                    type="button"
                    onClick={() => onSelectChord(m.symbol)}
                    className="inline-flex items-center gap-1 rounded bg-indigo-600 px-3 py-1 text-xs font-bold text-white hover:bg-indigo-700"
                  >
                    <Check className="h-3.5 w-3.5" />
                    <span>{selectButtonLabel}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => copyTextSafe(m.symbol)}
                    className="inline-flex items-center gap-1 rounded bg-stone-900 px-2.5 py-1 text-xs font-semibold text-white hover:bg-stone-800"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>{copiedSymbol === m.symbol ? 'Copied!' : 'Copy'}</span>
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

interface ChordLookupModalProps {
  open: boolean;
  songKey: string;
  onClose: () => void;
}

export function ChordLookupModal({ open, songKey, onClose }: ChordLookupModalProps) {
  if (!open) return null;

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/50 p-4 backdrop-blur-xs print:hidden"
    >
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-stone-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-stone-200 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Search className="h-4 w-4 text-indigo-600" />
            <div>
              <h2 className="text-base font-bold text-stone-900">
                Chord Lookup (Bottom Bass Note Upward)
              </h2>
              <p className="text-xs text-stone-500">
                Tap or type the notes you are playing from lowest (LH bass) to highest (RH top).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          <ChordLookupPanel songKey={songKey} />
        </div>
      </div>
    </div>
  );
}
