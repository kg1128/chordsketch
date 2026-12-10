'use client';

import { useEffect, useRef, useState } from 'react';

export type MidiCaptureStatus = 'connecting' | 'ready' | 'no-devices' | 'unsupported' | 'denied';

/**
 * Listens to every Web MIDI input and captures the chord being played.
 *
 * A capture starts with the first key pressed after all keys were up, and keeps
 * adding every key pressed while at least one key is still held (so a rolled or
 * arpeggiated chord is captured whole). Releasing every key freezes the capture
 * until the next key is pressed. Sustain pedal is ignored on purpose.
 */
export function useMidiChordCapture(enabled: boolean) {
  const [status, setStatus] = useState<MidiCaptureStatus>('connecting');
  const [deviceNames, setDeviceNames] = useState<string[]>([]);
  const [captured, setCaptured] = useState<number[]>([]);
  const [heldCount, setHeldCount] = useState(0);
  const held = useRef(new Set<number>());
  const capture = useRef(new Set<number>());

  useEffect(() => {
    if (!enabled) return;
    if (typeof navigator === 'undefined' || !('requestMIDIAccess' in navigator)) {
      setStatus('unsupported');
      return;
    }

    let access: MIDIAccess | null = null;
    let cancelled = false;

    const onMessage = (ev: MIDIMessageEvent) => {
      const data = ev.data;
      if (!data || data.length < 3) return;
      const cmd = data[0] & 0xf0;
      const note = data[1];
      const velocity = data[2];
      if (cmd === 0x90 && velocity > 0) {
        if (held.current.size === 0) capture.current = new Set();
        held.current.add(note);
        capture.current.add(note);
        setCaptured([...capture.current].sort((a, b) => a - b));
      } else if (cmd === 0x80 || (cmd === 0x90 && velocity === 0)) {
        held.current.delete(note);
      } else {
        return;
      }
      setHeldCount(held.current.size);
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
      held.current.clear();
    };
  }, [enabled]);

  const clear = () => {
    capture.current = new Set();
    setCaptured([]);
  };

  return { status, deviceNames, captured, heldCount, clear };
}
