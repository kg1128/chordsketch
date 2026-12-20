'use client';

import { useEffect, useRef, useState } from 'react';

export type MidiCaptureStatus = 'connecting' | 'ready' | 'no-devices' | 'unsupported' | 'denied';

export interface MidiCaptureOptions {
  useSustainPedal?: boolean;
  onNoteOn?: (midi: number, velocity: number) => void;
  onNoteOff?: (midi: number) => void;
}

/**
 * Listens to every Web MIDI input and captures the chord being played.
 *
 * A capture starts with the first key pressed after all active keys (and optional
 * sustain pedal) were released, and keeps adding every key pressed while at least
 * one key is still active (so a rolled or arpeggiated chord is captured whole).
 * Releasing every key freezes the capture until the next key is pressed.
 */
export function useMidiChordCapture(enabled: boolean, options: MidiCaptureOptions = {}) {
  const [status, setStatus] = useState<MidiCaptureStatus>('connecting');
  const [deviceNames, setDeviceNames] = useState<string[]>([]);
  const [captured, setCaptured] = useState<number[]>([]);
  const [held, setHeld] = useState<number[]>([]);
  const [heldCount, setHeldCount] = useState(0);
  const [sustainDown, setSustainDown] = useState(false);

  const optionsRef = useRef<MidiCaptureOptions>(options);
  optionsRef.current = options;

  const physicalHeld = useRef(new Set<number>());
  const sustained = useRef(new Set<number>());
  const sustainDownRef = useRef(false);
  const capture = useRef(new Set<number>());

  useEffect(() => {
    if (!enabled) {
      physicalHeld.current.clear();
      sustained.current.clear();
      sustainDownRef.current = false;
      setHeld([]);
      setHeldCount(0);
      setSustainDown(false);
      return;
    }
    if (typeof navigator === 'undefined' || !('requestMIDIAccess' in navigator)) {
      setStatus('unsupported');
      return;
    }

    let access: MIDIAccess | null = null;
    let cancelled = false;

    const syncActive = () => {
      const union = new Set<number>(physicalHeld.current);
      if (optionsRef.current.useSustainPedal) {
        sustained.current.forEach((n) => union.add(n));
      }
      const sorted = [...union].sort((a, b) => a - b);
      setHeld(sorted);
      setHeldCount(sorted.length);
    };

    const onMessage = (ev: MIDIMessageEvent) => {
      const data = ev.data;
      if (!data || data.length < 3) return;
      const cmd = data[0] & 0xf0;
      const d1 = data[1];
      const d2 = data[2];
      const opts = optionsRef.current;

      if (cmd === 0x90 && d2 > 0) {
        const activeSize =
          physicalHeld.current.size + (opts.useSustainPedal ? sustained.current.size : 0);
        if (activeSize === 0) capture.current = new Set();
        sustained.current.delete(d1);
        physicalHeld.current.add(d1);
        capture.current.add(d1);
        opts.onNoteOn?.(d1, d2 / 127);
        setCaptured([...capture.current].sort((a, b) => a - b));
        syncActive();
      } else if (cmd === 0x80 || (cmd === 0x90 && d2 === 0)) {
        physicalHeld.current.delete(d1);
        if (opts.useSustainPedal && sustainDownRef.current) {
          sustained.current.add(d1);
        } else {
          opts.onNoteOff?.(d1);
        }
        syncActive();
      } else if (cmd === 0xb0 && d1 === 64) {
        const down = d2 >= 64;
        const wasDown = sustainDownRef.current;
        sustainDownRef.current = down;
        setSustainDown(down);
        if (wasDown && !down) {
          sustained.current.forEach((n) => {
            if (!physicalHeld.current.has(n)) {
              opts.onNoteOff?.(n);
            }
          });
          sustained.current.clear();
          syncActive();
        }
      }
    };

    const attach = () => {
      if (!access) return;
      const names: string[] = [];
      access.inputs.forEach((input) => {
        input.onmidimessage = onMessage;
        names.push(input.name ?? 'MIDI input');
      });
      setDeviceNames(names);
      setStatus(names.length > 0 ? 'ready' : 'no-devices');
    };

    navigator
      .requestMIDIAccess()
      .then((a) => {
        if (cancelled) return;
        access = a;
        attach();
        a.onstatechange = attach;
      })
      .catch(() => {
        if (!cancelled) setStatus('denied');
      });

    return () => {
      cancelled = true;
      if (access) {
        access.onstatechange = null;
        access.inputs.forEach((input) => {
          input.onmidimessage = null;
        });
      }
      physicalHeld.current.clear();
      sustained.current.clear();
      sustainDownRef.current = false;
      setHeld([]);
      setHeldCount(0);
      setSustainDown(false);
    };
  }, [enabled]);

  const clear = () => {
    capture.current = new Set();
    setCaptured([]);
  };

  return { status, deviceNames, captured, held, heldCount, sustainDown, clear };
}
