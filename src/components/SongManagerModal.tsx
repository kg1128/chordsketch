'use client';

import React, { useState } from 'react';
import { Check, Copy, FolderOpen, Pencil, Trash2, X } from 'lucide-react';
import { Song } from '@/types/chordsketch';

export function getSongContentFingerprint(s: Song): string {
  return JSON.stringify({
    title: s.title.trim(),
    subtitle: (s.subtitle || '').trim(),
    key: s.key.trim(),
    timeSignature: s.timeSignature.trim(),
    passes: s.passes.map((p) => ({
      label: p.label,
      keyOverride: p.keyOverride || '',
      sections: p.sections.map((sec) => ({
        label: sec.label,
        lines: sec.lines.map((l) => ({
          lyrics: l.lyrics,
          chords: l.chords.map((c) => ({
            symbol: c.symbol,
            altSymbol: c.altSymbol || '',
            charIndex: c.charIndex,
            isPassing: Boolean(c.isPassing),
            isHold: Boolean(c.isHold),
            footnoteRef: c.footnoteRef || '',
            sheetNote: c.sheetNote || '',
          })),
          altChords: (l.altChords ?? []).map((c) => ({
            symbol: c.symbol,
            charIndex: c.charIndex,
            isPassing: Boolean(c.isPassing),
            isHold: Boolean(c.isHold),
            sheetNote: c.sheetNote || '',
          })),
        })),
      })),
    })),
    footnotes: s.footnotes,
  });
}

interface SongManagerModalProps {
  open: boolean;
  songs: Song[];
  activeSongId: string;
  sheetsDirHint: string;
  onClose: () => void;
  onSelectSong: (songId: string) => void;
  onRenameSong: (songId: string, newTitle: string) => void;
  onDuplicateSong: (song: Song) => void;
  onDeleteSong: (songId: string) => void;
  onRemoveExactDuplicates: () => void;
}

export function SongManagerModal({
  open,
  songs,
  activeSongId,
  sheetsDirHint,
  onClose,
  onSelectSong,
  onRenameSong,
  onDuplicateSong,
  onDeleteSong,
  onRemoveExactDuplicates,
}: SongManagerModalProps) {
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  if (!open) return null;

  // Detect duplicate titles+keys and exact content duplicates
  const signatureCounts = new Map<string, number>();
  const seenFingerprints = new Set<string>();
  let exactDuplicateCount = 0;

  for (const s of songs) {
    const sig = `${s.title.trim().toLowerCase()}::${s.key.trim().toLowerCase()}`;
    signatureCounts.set(sig, (signatureCounts.get(sig) ?? 0) + 1);

    const fp = getSongContentFingerprint(s);
    if (seenFingerprints.has(fp)) {
      exactDuplicateCount++;
    } else {
      seenFingerprints.add(fp);
    }
  }

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/50 p-4 backdrop-blur-xs print:hidden"
    >
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-stone-200 bg-white shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 px-5 py-3.5">
          <div>
            <h2 className="text-base font-bold text-stone-900">
              Manage Sheets ({songs.length})
            </h2>
            <p className="cs-mono text-[11px] text-stone-500">
              Auto-saved to: {sheetsDirHint}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {exactDuplicateCount > 0 && (
              <button
                type="button"
                onClick={onRemoveExactDuplicates}
                className="rounded-md bg-amber-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-700"
              >
                Remove {exactDuplicateCount} Exact Duplicate{exactDuplicateCount === 1 ? '' : 's'}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          <ul className="space-y-2">
            {songs.map((s) => {
              const isActive = s.id === activeSongId;
              const sig = `${s.title.trim().toLowerCase()}::${s.key.trim().toLowerCase()}`;
              const isDuplicateTitle = (signatureCounts.get(sig) ?? 0) > 1;
              const chordCount = s.passes.reduce(
                (acc, p) =>
                  acc +
                  p.sections.reduce(
                    (sAcc, sec) =>
                      sAcc + sec.lines.reduce((lAcc, l) => lAcc + l.chords.length, 0),
                    0
                  ),
                0
              );

              return (
                <li
                  key={s.id}
                  data-testid={`manage-song-row-${s.id}`}
                  className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 transition-colors ${
                    isActive
                      ? 'border-indigo-300 bg-indigo-50/50'
                      : 'border-stone-200 bg-white hover:border-stone-300'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    {renamingId === s.id ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          autoFocus
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && renameDraft.trim()) {
                              onRenameSong(s.id, renameDraft.trim());
                              setRenamingId(null);
                            } else if (e.key === 'Escape') {
                              setRenamingId(null);
                            }
                          }}
                          className="min-w-0 flex-1 rounded border border-indigo-400 bg-white px-2 py-1 text-sm font-bold text-stone-900 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            if (renameDraft.trim()) onRenameSong(s.id, renameDraft.trim());
                            setRenamingId(null);
                          }}
                          className="rounded bg-indigo-600 p-1 text-white hover:bg-indigo-700"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            onSelectSong(s.id);
                            onClose();
                          }}
                          className="truncate text-left text-sm font-bold text-stone-900 hover:text-indigo-700"
                        >
                          {s.title}
                        </button>
                        {isActive && (
                          <span className="rounded bg-indigo-600 px-1.5 py-0.5 text-[10px] font-bold text-white uppercase">
                            Active
                          </span>
                        )}
                        {isDuplicateTitle && (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                            Duplicate Title
                          </span>
                        )}
                      </div>
                    )}

                    <p className="mt-0.5 text-xs text-stone-500">
                      Key: <strong>{s.key}</strong> · {s.passes.length} pass
                      {s.passes.length === 1 ? '' : 'es'} · {chordCount} chords · Updated{' '}
                      {s.updatedAt
                        ? new Date(s.updatedAt).toLocaleString([], {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })
                        : 'recently'}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {!isActive && (
                      <button
                        type="button"
                        onClick={() => {
                          onSelectSong(s.id);
                          onClose();
                        }}
                        className="inline-flex items-center gap-1 rounded border border-stone-300 bg-white px-2.5 py-1 text-xs font-semibold text-stone-800 hover:bg-stone-100"
                      >
                        <FolderOpen className="h-3.5 w-3.5 text-indigo-600" />
                        <span>Open</span>
                      </button>
                    )}

                    <button
                      type="button"
                      title="Rename sheet"
                      onClick={() => {
                        setRenamingId(s.id);
                        setRenameDraft(s.title);
                      }}
                      className="rounded border border-stone-200 bg-white p-1.5 text-stone-600 hover:bg-stone-100 hover:text-stone-900"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>

                    <button
                      type="button"
                      title="Duplicate sheet"
                      onClick={() => onDuplicateSong(s)}
                      className="rounded border border-stone-200 bg-white p-1.5 text-stone-600 hover:bg-stone-100 hover:text-stone-900"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>

                    <button
                      type="button"
                      data-testid={`delete-song-btn-${s.id}`}
                      disabled={songs.length <= 1}
                      title={
                        songs.length <= 1
                          ? 'Cannot delete the only remaining sheet'
                          : 'Delete sheet from library and disk'
                      }
                      onClick={() => onDeleteSong(s.id)}
                      className="inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 px-2 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-35"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Delete</span>
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </div>
  );
}
