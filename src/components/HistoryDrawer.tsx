'use client';

import React from 'react';
import { BookmarkPlus, Clock, RotateCcw, X } from 'lucide-react';
import { Song, SongSnapshot } from '@/types/chordsketch';

interface HistoryDrawerProps {
  open: boolean;
  snapshots: SongSnapshot[];
  onClose: () => void;
  onSaveManualSnapshot: () => void;
  onRestoreSnapshot: (song: Song, reason: string) => void;
}

export function HistoryDrawer({
  open,
  snapshots,
  onClose,
  onSaveManualSnapshot,
  onRestoreSnapshot,
}: HistoryDrawerProps) {
  if (!open) return null;

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex justify-end bg-stone-950/40 backdrop-blur-xs print:hidden"
    >
      <div className="flex h-full w-full max-w-md flex-col border-l border-stone-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-stone-200 px-4 py-3.5">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-indigo-600" />
            <h2 className="text-sm font-bold text-stone-900">
              Version Archive
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="border-b border-stone-100 bg-stone-50 px-4 py-2.5">
          <button
            type="button"
            onClick={onSaveManualSnapshot}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-stone-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-stone-800"
          >
            <BookmarkPlus className="h-3.5 w-3.5" />
            <span>Save Checkpoint Snapshot Now</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {snapshots.length === 0 ? (
            <p className="py-8 text-center text-xs text-stone-500">
              No snapshots yet. Snapshots save automatically before Vision conversions, transpositions, and pass branching, or when you click Save Checkpoint above.
            </p>
          ) : (
            <ul className="space-y-2.5">
              {snapshots.map((snap) => {
                const totalChords = snap.song.passes.reduce(
                  (acc, p) =>
                    acc +
                    p.sections.reduce(
                      (sAcc, s) => sAcc + s.lines.reduce((lAcc, l) => lAcc + l.chords.length, 0),
                      0
                    ),
                  0
                );
                return (
                  <li
                    key={snap.id}
                    className="rounded-lg border border-stone-200 bg-stone-50/60 p-3 transition-colors hover:border-stone-300"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold text-stone-900">{snap.reason}</p>
                        <p className="mt-0.5 text-[11px] text-stone-500">
                          {new Date(snap.createdAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                            second: '2-digit',
                          })}{' '}
                          · {snap.song.key} · {snap.song.passes.length} pass
                          {snap.song.passes.length === 1 ? '' : 'es'} · {totalChords} chords
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onRestoreSnapshot(snap.song, snap.reason)}
                        className="inline-flex shrink-0 items-center gap-1 rounded border border-indigo-200 bg-white px-2.5 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-50"
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span>Restore</span>
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
