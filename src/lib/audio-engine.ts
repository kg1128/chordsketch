'use client';

import { LyricLine, Pass, Section, Song } from '@/types/chordsketch';
import { voiceChordSymbolToMidi } from './chord-voicer-and-lookup';

let sharedCtx: AudioContext | null = null;
let masterCompressor: DynamicsCompressorNode | null = null;
const activeStopHandles = new Set<() => void>();

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!sharedCtx) {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    sharedCtx = new Ctor();
    masterCompressor = sharedCtx.createDynamicsCompressor();
    masterCompressor.threshold.value = -14;
    masterCompressor.knee.value = 18;
    masterCompressor.ratio.value = 4;
    masterCompressor.attack.value = 0.004;
    masterCompressor.release.value = 0.2;
    masterCompressor.connect(sharedCtx.destination);
  }
  if (sharedCtx.state === 'suspended') {
    sharedCtx.resume().catch(() => {});
  }
  return sharedCtx;
}

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Synthesizes a single warm acoustic/electric jazz piano note at `startTime`
 * with hammer transient, harmonic warmth, and smooth natural decay.
 */
function triggerPianoVoice(
  ctx: AudioContext,
  dest: AudioNode,
  midi: number,
  startTime: number,
  durationSec: number,
  velocity = 0.72
): () => void {
  const freq = midiToFreq(midi);
  const isBass = midi < 50;

  // Main body oscillator (warm triangle) + harmonic overtone oscillator (sine 2x + soft sawtooth warmth)
  const oscBody = ctx.createOscillator();
  const oscWarm = ctx.createOscillator();
  const oscSparkle = ctx.createOscillator();

  oscBody.type = 'triangle';
  oscBody.frequency.setValueAtTime(freq, startTime);

  oscWarm.type = 'sine';
  oscWarm.frequency.setValueAtTime(freq, startTime);

  oscSparkle.type = 'sawtooth';
  oscSparkle.frequency.setValueAtTime(freq, startTime);
  oscSparkle.detune.setValueAtTime(isBass ? 1.5 : 2.5, startTime);

  const sparkleGain = ctx.createGain();
  sparkleGain.gain.setValueAtTime(isBass ? 0.08 : 0.055, startTime);
  sparkleGain.gain.exponentialRampToValueAtTime(0.004, startTime + Math.min(0.6, durationSec * 0.5));

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  const peakCutoff = Math.min(4800, freq * (isBass ? 6.5 : 5.2));
  const sustainCutoff = Math.max(260, freq * 2.1);
  filter.frequency.setValueAtTime(peakCutoff, startTime);
  filter.frequency.exponentialRampToValueAtTime(sustainCutoff, startTime + 0.35);

  const amp = ctx.createGain();
  const peakGain = (isBass ? 0.24 : 0.16) * velocity;
  amp.gain.setValueAtTime(0.0001, startTime);
  amp.gain.linearRampToValueAtTime(peakGain, startTime + 0.009);
  amp.gain.exponentialRampToValueAtTime(peakGain * 0.52, startTime + 0.22);
  amp.gain.exponentialRampToValueAtTime(0.0008, startTime + durationSec + 0.28);

  oscBody.connect(filter);
  oscWarm.connect(filter);
  oscSparkle.connect(sparkleGain);
  sparkleGain.connect(filter);
  filter.connect(amp);
  amp.connect(dest);

  const stopAt = startTime + durationSec + 0.32;
  oscBody.start(startTime);
  oscWarm.start(startTime);
  oscSparkle.start(startTime);

  oscBody.stop(stopAt);
  oscWarm.stop(stopAt);
  oscSparkle.stop(stopAt);

  return () => {
    try {
      const now = ctx.currentTime;
      amp.gain.cancelScheduledValues(now);
      amp.gain.setValueAtTime(Math.max(0.0001, amp.gain.value), now);
      amp.gain.exponentialRampToValueAtTime(0.0001, now + 0.04);
      oscBody.stop(now + 0.05);
      oscWarm.stop(now + 0.05);
      oscSparkle.stop(now + 0.05);
    } catch {
      // already stopped
    }
  };
}

export function playSingleMidiNote(midi: number, durationSec = 0.9): void {
  const ctx = getAudioContext();
  if (!ctx || !masterCompressor) return;
  triggerPianoVoice(ctx, masterCompressor, midi, ctx.currentTime + 0.01, durationSec, 0.78);
}

/**
 * Starts a sustained piano voice for live MIDI free-play and returns an idempotent
 * stop handle to release the note cleanly on Note Off / sustain pedal up.
 */
export function startLiveMidiNote(midi: number, velocity = 0.78): () => void {
  const ctx = getAudioContext();
  if (!ctx || !masterCompressor) return () => {};
  const durationSec = 4.5;
  const clampedVel = Math.max(0.18, Math.min(1, velocity));
  const stopFn = triggerPianoVoice(ctx, masterCompressor, midi, ctx.currentTime + 0.005, durationSec, clampedVel);
  activeStopHandles.add(stopFn);
  let stopped = false;
  const timer = setTimeout(() => {
    stopped = true;
    activeStopHandles.delete(stopFn);
  }, 5000);
  return () => {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    activeStopHandles.delete(stopFn);
    stopFn();
  };
}

export function playMidiVoicing(midis: number[], durationSec = 1.45, rollMs = 15): void {
  const ctx = getAudioContext();
  if (!ctx || !masterCompressor || midis.length === 0) return;

  const base = ctx.currentTime + 0.01;
  const sorted = [...midis].sort((a, b) => a - b);
  sorted.forEach((m, idx) => {
    const start = base + (idx * rollMs) / 1000;
    const vel = idx === 0 ? 0.82 : idx === sorted.length - 1 ? 0.76 : 0.66;
    const stopFn = triggerPianoVoice(ctx, masterCompressor!, m, start, durationSec, vel);
    activeStopHandles.add(stopFn);
    setTimeout(() => activeStopHandles.delete(stopFn), (durationSec + 0.4) * 1000);
  });
}

export function playChordSymbolOnce(symbol: string, durationSec = 1.4): void {
  const midis = voiceChordSymbolToMidi(symbol);
  if (midis.length > 0) {
    playMidiVoicing(midis, durationSec);
  }
}

export type PlaybackVariant = 'main' | 'alt';

export interface PlaybackEvent {
  lineId: string;
  chordId: string;
  symbol: string;
  durationSec: number;
  lane: 'main' | 'alt';
  midiVoicing?: number[];
}

export interface SequenceHandle {
  stop: () => void;
}

export function lineHasAlternates(line: LyricLine): boolean {
  return Boolean(
    (line.altChords && line.altChords.length > 0) ||
      line.chords.some((c) => Boolean(c.altSymbol))
  );
}

export function songHasAlternates(song: Song): boolean {
  return song.passes.some((p) => p.sections.some((s) => s.lines.some(lineHasAlternates)));
}

export function buildPlaybackEventsForLines(
  lines: LyricLine[],
  bpm: number,
  variant: PlaybackVariant = 'main'
): PlaybackEvent[] {
  const beatSec = 60 / Math.max(36, Math.min(200, bpm || 76));
  const phraseBeats = 8;

  // Flatten chords across lines first so cross-line real `timeSec` deltas flow smoothly
  const flatItems: {
    line: LyricLine;
    chord: LyricLine['chords'][number];
    useAltRow: boolean;
    totalSpan: number;
    nextInLine?: LyricLine['chords'][number];
  }[] = [];

  for (const line of lines) {
    const useAltRow = variant === 'alt' && Boolean(line.altChords && line.altChords.length > 0);
    const sourceChords = useAltRow ? line.altChords! : line.chords;
    if (sourceChords.length === 0) continue;

    const sorted = [...sourceChords].sort((a, b) => a.charIndex - b.charIndex);
    const totalSpan = Math.max(
      line.lyrics.length + 4,
      sorted[sorted.length - 1].charIndex + 6,
      24
    );

    for (let i = 0; i < sorted.length; i++) {
      flatItems.push({
        line,
        chord: sorted[i],
        useAltRow,
        totalSpan,
        nextInLine: sorted[i + 1],
      });
    }
  }

  const events: PlaybackEvent[] = [];

  for (let idx = 0; idx < flatItems.length; idx++) {
    const { line, chord: curr, useAltRow, totalSpan, nextInLine } = flatItems[idx];
    const nextOverall = flatItems[idx + 1]?.chord;

    const playedSymbol =
      variant === 'alt' && !useAltRow && curr.altSymbol ? curr.altSymbol : curr.symbol;
    const isSubstitutedAlt = variant === 'alt' && !useAltRow && Boolean(curr.altSymbol);

    let durationSec: number;
    if (typeof curr.timeSec === 'number' && Number.isFinite(curr.timeSec)) {
      if (
        nextOverall &&
        typeof nextOverall.timeSec === 'number' &&
        Number.isFinite(nextOverall.timeSec) &&
        nextOverall.timeSec > curr.timeSec
      ) {
        durationSec = Math.max(0.25, Math.min(8.5, nextOverall.timeSec - curr.timeSec));
      } else if (typeof curr.durationSec === 'number' && curr.durationSec > 0) {
        durationSec = Math.max(0.35, Math.min(8.5, curr.durationSec));
      } else {
        durationSec = curr.isHold ? 3.2 : 1.8;
      }
    } else {
      const startCol = curr.charIndex;
      const endCol = nextInLine ? Math.max(startCol + 2, nextInLine.charIndex) : totalSpan;
      const colSpan = Math.max(2, endCol - startCol);

      let beats = (colSpan / totalSpan) * phraseBeats;
      if (curr.isPassing) {
        beats = Math.max(0.85, Math.min(1.75, beats));
      } else if (curr.isHold) {
        beats = Math.max(2.6, beats * 1.35);
      } else {
        beats = Math.max(1.2, Math.min(4.0, beats));
      }
      durationSec = beats * beatSec;
    }

    events.push({
      lineId: line.id,
      chordId: curr.id,
      symbol: playedSymbol,
      durationSec,
      lane: useAltRow ? 'alt' : 'main',
      ...(!isSubstitutedAlt && curr.midiVoicing && curr.midiVoicing.length > 0
        ? { midiVoicing: curr.midiVoicing }
        : {}),
    });
  }

  return events;
}

export function collectLinesFromPass(pass: Pass): LyricLine[] {
  return pass.sections.flatMap((s: Section) => s.lines);
}

export function collectLinesFromSong(song: Song): LyricLine[] {
  return song.passes.flatMap((p) => collectLinesFromPass(p));
}

export function stopAllPlayback(): void {
  for (const stopFn of activeStopHandles) {
    stopFn();
  }
  activeStopHandles.clear();
}

export function startChordSequence(
  events: PlaybackEvent[],
  callbacks: {
    onStep: (event: PlaybackEvent, index: number) => void;
    onFinish: () => void;
  }
): SequenceHandle {
  stopAllPlayback();
  const ctx = getAudioContext();
  if (!ctx || !masterCompressor || events.length === 0) {
    callbacks.onFinish();
    return { stop: () => {} };
  }

  let cancelled = false;
  const timers: ReturnType<typeof setTimeout>[] = [];
  const startAudioTime = ctx.currentTime + 0.04;
  let offsetSec = 0;

  events.forEach((ev, idx) => {
    const evStart = startAudioTime + offsetSec;
    const midis =
      ev.midiVoicing && ev.midiVoicing.length > 0
        ? ev.midiVoicing
        : voiceChordSymbolToMidi(ev.symbol);

    midis.forEach((m, vIdx) => {
      const noteStart = evStart + vIdx * 0.014;
      const vel = vIdx === 0 ? 0.8 : vIdx === midis.length - 1 ? 0.74 : 0.64;
      const stopVoice = triggerPianoVoice(
        ctx,
        masterCompressor!,
        m,
        noteStart,
        ev.durationSec * 0.96,
        vel
      );
      activeStopHandles.add(stopVoice);
    });

    const uiTimer = setTimeout(() => {
      if (!cancelled) callbacks.onStep(ev, idx);
    }, Math.max(0, offsetSec * 1000));
    timers.push(uiTimer);

    offsetSec += ev.durationSec;
  });

  const endTimer = setTimeout(() => {
    if (!cancelled) callbacks.onFinish();
  }, offsetSec * 1000 + 80);
  timers.push(endTimer);

  const stop = () => {
    cancelled = true;
    timers.forEach(clearTimeout);
    stopAllPlayback();
  };

  return { stop };
}
