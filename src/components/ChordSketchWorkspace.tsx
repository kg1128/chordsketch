'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  CheckCircle2,
  Columns2,
  Copy,
  Download,
  FileCode2,
  FileJson,
  FilePlus2,
  FolderKanban,
  HardDrive,
  History,
  Layers,
  Music,
  Piano,
  Play,
  Plus,
  Printer,
  Redo2,
  RotateCcw,
  Search,
  Square,
  Trash2,
  Undo2,
} from 'lucide-react';
import { LyricLine, Pass, Section, Song, SongSnapshot } from '@/types/chordsketch';
import {
  buildPlaybackEventsForLines,
  collectLinesFromPass,
  collectLinesFromSong,
  PlaybackVariant,
  SequenceHandle,
  songHasAlternates,
  startChordSequence,
  stopAllPlayback,
} from '@/lib/audio-engine';
import { exportSongToChordPro } from '@/lib/chordpro';
import {
  COMMON_KEYS,
  semitonesBetweenKeys,
  transposeKeyLabel,
  transposePassChords,
  transposeSong,
} from '@/lib/music';
import { createBlankSong, createStarterSong } from '@/lib/sample-song';
import { deleteSnapshotsForSong, loadSnapshots, loadSongLibrary, saveSnapshot, saveSongLibrary } from '@/lib/storage';
import { ChordLookupModal } from './ChordLookupModal';
import { FreePlayPanel } from './FreePlayPanel';
import { HistoryDrawer } from './HistoryDrawer';
import { LyricLineRow } from './LyricLineRow';
import { SeedImportModal } from './SeedImportModal';
import { getSongContentFingerprint, SongManagerModal } from './SongManagerModal';

type LayoutView = 'stacked' | 'compare' | 'single';

function makeId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
}

const MAX_UNDO_STEPS = 60;

function getChordStructureSignature(s: Song): string {
  return JSON.stringify(
    s.passes.map((p) => ({
      id: p.id,
      keyOverride: p.keyOverride || '',
      sections: p.sections.map((sec) => ({
        id: sec.id,
        lines: sec.lines.map((l) => ({
          id: l.id,
          hasAltLane: Boolean(l.hasAltLane),
          chords: l.chords,
          altChords: l.altChords ?? [],
        })),
      })),
    }))
  );
}

export function ChordSketchWorkspace() {
  const [songs, setSongs] = useState<Song[]>(() => [createStarterSong()]);
  const songsRef = useRef<Song[]>(songs);
  songsRef.current = songs;

  const [activeSongId, setActiveSongId] = useState<string>('starter-terra-beata');
  const [hydrated, setHydrated] = useState(false);

  // Per-song Undo / Redo stacks + automatic once-per-session archive baseline tracker
  const [undoBySong, setUndoBySong] = useState<Record<string, Song[]>>({});
  const [redoBySong, setRedoBySong] = useState<Record<string, Song[]>>({});
  const sessionBaselineSavedRef = useRef<Set<string>>(new Set());
  const lastTextEditRef = useRef<{ songId: string; ts: number }>({ songId: '', ts: 0 });

  const [workspaceMode, setWorkspaceMode] = useState<'sheet' | 'freeplay'>('sheet');
  const [layoutView, setLayoutView] = useState<LayoutView>('stacked');
  const [focusedPassId, setFocusedPassId] = useState<string>('');
  const [compareRightPassId, setCompareRightPassId] = useState<string>('');

  const [lookupModalOpen, setLookupModalOpen] = useState(false);
  const [seedModalOpen, setSeedModalOpen] = useState(false);
  const [manageModalOpen, setManageModalOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!exportMenuOpen) return;
    const handleOutsideExport = (e: MouseEvent | TouchEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && exportMenuRef.current?.contains(target)) return;
      setExportMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutsideExport);
    document.addEventListener('touchstart', handleOutsideExport, { passive: true });
    return () => {
      document.removeEventListener('mousedown', handleOutsideExport);
      document.removeEventListener('touchstart', handleOutsideExport);
    };
  }, [exportMenuOpen]);

  const [snapshots, setSnapshots] = useState<SongSnapshot[]>([]);
  const [diskSaveInfo, setDiskSaveInfo] = useState<{
    state: 'loading' | 'saving' | 'saved' | 'offline';
    savedAt?: string;
    pathHint?: string;
  }>({ state: 'loading' });
  const [statusMessage, setStatusMessage] = useState<{
    kind: 'info' | 'success' | 'error';
    text: string;
  } | null>(null);

  // Playback state
  const seqRef = useRef<SequenceHandle | null>(null);
  const [playbackVariant, setPlaybackVariant] = useState<PlaybackVariant>('main');
  const [playingChordId, setPlayingChordId] = useState<string | null>(null);
  const [playingLineId, setPlayingLineId] = useState<string | null>(null);
  const [playingScopeLabel, setPlayingScopeLabel] = useState<string | null>(null);

  const [newFootnoteMarker, setNewFootnoteMarker] = useState('*');
  const [newFootnoteText, setNewFootnoteText] = useState('');

  // Load persisted disk library (migrating any newer browser IndexedDB work automatically)
  useEffect(() => {
    let mounted = true;
    loadSongLibrary().then(async ({ songs: loadedSongs, activeSongId: loadedId, diskStatus }) => {
      if (!mounted) return;
      setSongs(loadedSongs);
      setActiveSongId(loadedId);
      setDiskSaveInfo({
        state: diskStatus?.ok ? 'saved' : 'offline',
        savedAt: diskStatus?.savedAt,
        pathHint: diskStatus?.activeFile || diskStatus?.sheetsDir || 'sheets',
      });
      const snaps = await loadSnapshots(loadedId);
      if (mounted) {
        setSnapshots(snaps);
        setHydrated(true);
      }
    });
    return () => {
      mounted = false;
      seqRef.current?.stop();
      stopAllPlayback();
    };
  }, []);

  const song = useMemo(
    () => songs.find((s) => s.id === activeSongId) ?? songs[0],
    [songs, activeSongId]
  );

  const bpm = song.bpm ?? 76;

  // Keep pass selectors valid
  useEffect(() => {
    if (!song) return;
    if (!song.passes.some((p) => p.id === focusedPassId)) {
      setFocusedPassId(song.passes[0]?.id ?? '');
    }
    if (!song.passes.some((p) => p.id === compareRightPassId)) {
      setCompareRightPassId(song.passes[1]?.id ?? song.passes[0]?.id ?? '');
    }
  }, [song, focusedPassId, compareRightPassId]);

  // Debounced auto-save to disk (`sheets/*.json` + `*.cho`) and IndexedDB mirror
  useEffect(() => {
    if (!hydrated) return;
    setDiskSaveInfo((prev) => ({ ...prev, state: 'saving' }));
    const timer = setTimeout(async () => {
      const res = await saveSongLibrary(songs, activeSongId);
      setDiskSaveInfo({
        state: res.ok ? 'saved' : 'offline',
        savedAt: res.savedAt,
        pathHint: res.activeFile || res.sheetsDir || 'sheets',
      });
    }, 300);
    return () => clearTimeout(timer);
  }, [songs, activeSongId, hydrated]);

  // Refresh snapshots when switching song
  useEffect(() => {
    if (!hydrated || !song) return;
    handleStopPlayback();
    loadSnapshots(song.id).then(setSnapshots);
  }, [song?.id, hydrated]);

  const updateActiveSong = useCallback(
    (updater: (prev: Song) => Song) => {
      const current = songsRef.current.find((s) => s.id === song.id);
      if (!current) return;

      const rawNext = updater(current);
      if (getSongContentFingerprint(current) === getSongContentFingerprint(rawNext)) {
        return;
      }

      // Save an automatic "Session start baseline" archive snapshot on the first edit of this song in the session
      if (hydrated && !sessionBaselineSavedRef.current.has(current.id)) {
        sessionBaselineSavedRef.current.add(current.id);
        saveSnapshot(structuredClone(current), 'Session start baseline')
          .then((nextSnaps) => {
            if (nextSnaps.length > 0) setSnapshots(nextSnaps);
          })
          .catch(() => {});
      }

      const nowMs = Date.now();
      const chordsUnchanged =
        getChordStructureSignature(current) === getChordStructureSignature(rawNext);
      const isRapidTextKeystroke =
        chordsUnchanged &&
        lastTextEditRef.current.songId === current.id &&
        nowMs - lastTextEditRef.current.ts < 650;

      if (chordsUnchanged) {
        lastTextEditRef.current = { songId: current.id, ts: nowMs };
      } else {
        lastTextEditRef.current = { songId: '', ts: 0 };
      }

      if (!isRapidTextKeystroke) {
        const snapshotClone = structuredClone(current);
        setUndoBySong((prev) => ({
          ...prev,
          [current.id]: [snapshotClone, ...(prev[current.id] ?? [])].slice(0, MAX_UNDO_STEPS),
        }));
        setRedoBySong((prev) => ({
          ...prev,
          [current.id]: [],
        }));
      }

      const updated: Song = { ...rawNext, updatedAt: new Date(nowMs).toISOString() };
      setSongs((prevSongs) => prevSongs.map((s) => (s.id === current.id ? updated : s)));
    },
    [song.id, hydrated]
  );

  const undoStack = undoBySong[song.id] ?? [];
  const redoStack = redoBySong[song.id] ?? [];

  const handleUndo = useCallback(() => {
    const current = songsRef.current.find((s) => s.id === song.id);
    const stack = undoBySong[song.id] ?? [];
    if (!current || stack.length === 0) return;

    const [previousState, ...remainingUndo] = stack;
    const currentClone = structuredClone(current);
    const restored: Song = {
      ...structuredClone(previousState),
      updatedAt: new Date().toISOString(),
    };

    lastTextEditRef.current = { songId: '', ts: 0 };
    setUndoBySong((prev) => ({ ...prev, [song.id]: remainingUndo }));
    setRedoBySong((prev) => ({
      ...prev,
      [song.id]: [currentClone, ...(prev[song.id] ?? [])].slice(0, MAX_UNDO_STEPS),
    }));
    setSongs((prevSongs) => prevSongs.map((s) => (s.id === song.id ? restored : s)));
  }, [song.id, undoBySong]);

  const handleRedo = useCallback(() => {
    const current = songsRef.current.find((s) => s.id === song.id);
    const stack = redoBySong[song.id] ?? [];
    if (!current || stack.length === 0) return;

    const [nextState, ...remainingRedo] = stack;
    const currentClone = structuredClone(current);
    const reapplied: Song = {
      ...structuredClone(nextState),
      updatedAt: new Date().toISOString(),
    };

    lastTextEditRef.current = { songId: '', ts: 0 };
    setRedoBySong((prev) => ({ ...prev, [song.id]: remainingRedo }));
    setUndoBySong((prev) => ({
      ...prev,
      [song.id]: [currentClone, ...(prev[song.id] ?? [])].slice(0, MAX_UNDO_STEPS),
    }));
    setSongs((prevSongs) => prevSongs.map((s) => (s.id === song.id ? reapplied : s)));
  }, [song.id, redoBySong]);

  // Global keyboard shortcuts: Ctrl/Cmd+Z = Undo, Ctrl/Cmd+Shift+Z or Ctrl+Y = Redo
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      const key = e.key.toLowerCase();
      if (key === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
      } else if (key === 'y') {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo]);

  const recordSnapshot = useCallback(
    async (reason: string, targetSong?: Song) => {
      const snapTarget = targetSong ?? song;
      const nextSnaps = await saveSnapshot(snapTarget, reason);
      setSnapshots(nextSnaps);
    },
    [song]
  );

  const flashStatus = (kind: 'info' | 'success' | 'error', text: string) => {
    setStatusMessage({ kind, text });
  };

  // Playback handlers
  const handleStopPlayback = useCallback(() => {
    seqRef.current?.stop();
    seqRef.current = null;
    stopAllPlayback();
    setPlayingChordId(null);
    setPlayingLineId(null);
    setPlayingScopeLabel(null);
  }, []);

  const playLines = (
    lines: LyricLine[],
    scopeLabel: string,
    variantOverride?: PlaybackVariant
  ) => {
    const activeVar = variantOverride ?? playbackVariant;
    const events = buildPlaybackEventsForLines(lines, bpm, activeVar);
    if (events.length === 0) {
      flashStatus('info', 'Add at least one chord to play.');
      return;
    }
    setPlayingScopeLabel(scopeLabel);
    seqRef.current = startChordSequence(events, {
      onStep: (ev) => {
        setPlayingChordId(ev.chordId);
        setPlayingLineId(ev.lineId);
      },
      onFinish: () => {
        setPlayingChordId(null);
        setPlayingLineId(null);
        setPlayingScopeLabel(null);
        seqRef.current = null;
      },
    });
  };

  const handlePlayWholeSheet = () => {
    if (playingScopeLabel) {
      handleStopPlayback();
      return;
    }
    const targetLines =
      layoutView === 'single' && focusedPass
        ? collectLinesFromPass(focusedPass)
        : collectLinesFromSong(song);
    playLines(targetLines, layoutView === 'single' && focusedPass ? focusedPass.label : song.title);
  };

  const updateSpecificLine = (
    passId: string,
    sectionId: string,
    lineId: string,
    updater: (prev: LyricLine) => LyricLine
  ) => {
    updateActiveSong((prev) => ({
      ...prev,
      passes: prev.passes.map((p) =>
        p.id !== passId
          ? p
          : {
              ...p,
              sections: p.sections.map((sec) =>
                sec.id !== sectionId
                  ? sec
                  : {
                      ...sec,
                      lines: sec.lines.map((l) => (l.id === lineId ? updater(l) : l)),
                    }
              ),
            }
      ),
    }));
  };

  const upsertFootnote = (marker: string, text: string) => {
    const cleanMarker = marker.trim();
    if (!cleanMarker) return;
    updateActiveSong((prev) => {
      const idx = prev.footnotes.findIndex((f) => f.marker === cleanMarker);
      const nextFootnotes = [...prev.footnotes];
      if (idx >= 0) {
        nextFootnotes[idx] = { marker: cleanMarker, text };
      } else {
        nextFootnotes.push({ marker: cleanMarker, text });
      }
      return { ...prev, footnotes: nextFootnotes };
    });
  };

  // Transpose whole song
  const handleTransposeSongToKey = async (targetKey: string) => {
    const delta = semitonesBetweenKeys(song.key, targetKey);
    if (delta === 0 && targetKey === song.key) return;
    await recordSnapshot(`Before Transpose (${song.key} -> ${targetKey})`);
    updateActiveSong((prev) => transposeSong(prev, delta, targetKey));
    flashStatus('info', `Transposed song from ${song.key} to ${targetKey}.`);
  };

  const handleStepTransposeSong = async (semitones: number) => {
    const nextKey = transposeKeyLabel(song.key, semitones);
    await recordSnapshot(`Before Transpose (${semitones > 0 ? `+${semitones}` : semitones} st)`);
    updateActiveSong((prev) => transposeSong(prev, semitones, nextKey));
    flashStatus('info', `Transposed song to ${nextKey}.`);
  };

  // Branch / Duplicate a Pass
  const handleDuplicatePass = async (sourcePass: Pass, semitoneShift = 0) => {
    await recordSnapshot(`Before Duplicating ${sourcePass.label}`);
    const baseCloned: Pass = {
      id: makeId('pass'),
      label:
        semitoneShift !== 0
          ? `Pass ${song.passes.length + 1} - ${transposeKeyLabel(
              sourcePass.keyOverride || song.key,
              semitoneShift
            )} Mod`
          : `${sourcePass.label} (VAR ${song.passes.length + 1})`,
      keyOverride: sourcePass.keyOverride || song.key,
      sections: sourcePass.sections.map((sec) => ({
        id: makeId('sec'),
        label: sec.label,
        lines: sec.lines.map((ln) => ({
          id: makeId('line'),
          lineNumber: ln.lineNumber,
          lyrics: ln.lyrics,
          chords: ln.chords.map((c) => ({ ...c, id: makeId('ch') })),
          ...(ln.hasAltLane
            ? {
                hasAltLane: true,
                altLabel: ln.altLabel,
                altChords: (ln.altChords ?? []).map((c) => ({ ...c, id: makeId('ch') })),
              }
            : {}),
        })),
      })),
    };

    const finalPass =
      semitoneShift !== 0
        ? transposePassChords(
            baseCloned,
            semitoneShift,
            transposeKeyLabel(sourcePass.keyOverride || song.key, semitoneShift)
          )
        : baseCloned;

    updateActiveSong((prev) => ({
      ...prev,
      passes: [...prev.passes, finalPass],
    }));

    setCompareRightPassId(finalPass.id);
    flashStatus('success', `Created variation "${finalPass.label}".`);
  };

  const handleTransposeSinglePass = async (passObj: Pass, targetKey: string) => {
    const currentPassKey = passObj.keyOverride || song.key;
    const delta = semitonesBetweenKeys(currentPassKey, targetKey);
    if (delta === 0 && targetKey === currentPassKey) return;
    await recordSnapshot(`Before Pass Transpose (${passObj.label} -> ${targetKey})`);
    updateActiveSong((prev) => ({
      ...prev,
      passes: prev.passes.map((p) =>
        p.id === passObj.id ? transposePassChords(p, delta, targetKey) : p
      ),
    }));
    flashStatus('info', `Transposed ${passObj.label} to ${targetKey}.`);
  };

  const handleDuplicateSection = async (passId: string, sec: Section) => {
    await recordSnapshot(`Before Duplicating Section ${sec.label}`);
    const copySec: Section = {
      id: makeId('sec'),
      label: `${sec.label} (VAR)`,
      lines: sec.lines.map((ln) => ({
        id: makeId('line'),
        lineNumber: ln.lineNumber,
        lyrics: ln.lyrics,
        chords: ln.chords.map((c) => ({ ...c, id: makeId('ch') })),
        ...(ln.hasAltLane
          ? {
              hasAltLane: true,
              altLabel: ln.altLabel,
              altChords: (ln.altChords ?? []).map((c) => ({ ...c, id: makeId('ch') })),
            }
          : {}),
      })),
    };
    updateActiveSong((prev) => ({
      ...prev,
      passes: prev.passes.map((p) => {
        if (p.id !== passId) return p;
        const idx = p.sections.findIndex((s) => s.id === sec.id);
        const nextSecs = [...p.sections];
        nextSecs.splice(idx + 1, 0, copySec);
        return { ...p, sections: nextSecs };
      }),
    }));
  };

  // Export utilities
  const downloadTextFile = (
    filename: string,
    content: string,
    mime = 'text/plain;charset=utf-8'
  ) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const slugTitle =
    song.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '') || 'chordsketch';

  const handleExportChordPro = () => {
    const cho = exportSongToChordPro(song);
    downloadTextFile(`${slugTitle}.cho`, cho);
    setExportMenuOpen(false);
    flashStatus('success', `Downloaded ${slugTitle}.cho`);
  };

  const handleCopyChordPro = async () => {
    const cho = exportSongToChordPro(song);
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(cho);
    } else {
      const ta = document.createElement('textarea');
      ta.value = cho;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setExportMenuOpen(false);
    flashStatus('success', 'Copied ChordPro lead sheet to clipboard.');
  };

  const handleExportJson = () => {
    downloadTextFile(
      `${slugTitle}.chordsketch.json`,
      JSON.stringify(song, null, 2),
      'application/json'
    );
    setExportMenuOpen(false);
    flashStatus('success', `Downloaded ${slugTitle}.chordsketch.json`);
  };

  const handleImportNewSong = async (imported: Song, sourceLabel: string) => {
    const incomingFp = getSongContentFingerprint(imported);
    let targetId = imported.id;
    setSongs((prev) => {
      const exactMatch = prev.find(
        (s) => s.id === imported.id || getSongContentFingerprint(s) === incomingFp
      );
      if (exactMatch) {
        targetId = exactMatch.id;
        const merged = { ...imported, id: exactMatch.id, updatedAt: new Date().toISOString() };
        return [merged, ...prev.filter((s) => s.id !== exactMatch.id)];
      }
      return [imported, ...prev];
    });
    setActiveSongId(targetId);
    await saveSnapshot({ ...imported, id: targetId }, sourceLabel);
    flashStatus('success', `${sourceLabel}: "${imported.title}"`);
  };

  const handleDeleteSong = (songIdToDelete: string) => {
    if (songs.length <= 1) return;
    const remaining = songs.filter((s) => s.id !== songIdToDelete);
    if (activeSongId === songIdToDelete) {
      setActiveSongId(remaining[0].id);
    }
    setSongs(remaining);
    deleteSnapshotsForSong(songIdToDelete);
    flashStatus('info', 'Deleted sheet from library and disk.');
  };

  const handleDuplicateWholeSong = (source: Song) => {
    const copy: Song = {
      ...structuredClone(source),
      id: makeId('song'),
      title: `${source.title} (Copy)`,
      updatedAt: new Date().toISOString(),
    };
    setSongs((prev) => [copy, ...prev]);
    setActiveSongId(copy.id);
    flashStatus('success', `Duplicated "${source.title}".`);
  };

  const handleRemoveExactDuplicateSongs = () => {
    const seenFp = new Set<string>();
    const deduped: Song[] = [];
    // Prefer keeping the currently active song first if it's part of a duplicate pair
    const ordered = [
      ...songs.filter((s) => s.id === activeSongId),
      ...songs.filter((s) => s.id !== activeSongId),
    ];
    for (const s of ordered) {
      const fp = getSongContentFingerprint(s);
      if (!seenFp.has(fp)) {
        seenFp.add(fp);
        deduped.push(s);
      }
    }
    const removedCount = songs.length - deduped.length;
    setSongs(deduped);
    if (!deduped.some((s) => s.id === activeSongId) && deduped[0]) {
      setActiveSongId(deduped[0].id);
    }
    flashStatus('success', `Removed ${removedCount} exact duplicate sheet${removedCount === 1 ? '' : 's'}.`);
  };

  const renderPassCard = (passObj: Pass) => {
    const effectivePassKey = passObj.keyOverride || song.key;
    const isThisPassPlaying = playingScopeLabel === passObj.label;

    return (
      <section
        key={passObj.id}
        data-testid={`pass-block-${passObj.id}`}
        className="cs-pass-section mb-6 rounded-xl border border-stone-200/90 bg-white p-4 shadow-xs sm:p-5 print:mb-3 print:rounded-none print:border-none print:p-0 print:shadow-none"
      >
        {/* Pass Header */}
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 pb-2 print:mb-1.5 print:border-stone-800 print:pb-1">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <input
              type="text"
              value={passObj.label}
              onChange={(e) =>
                updateActiveSong((prev) => ({
                  ...prev,
                  passes: prev.passes.map((p) =>
                    p.id === passObj.id ? { ...p, label: e.target.value } : p
                  ),
                }))
              }
              aria-label="Pass label"
              className="min-w-0 flex-1 bg-transparent text-xs font-bold tracking-wider text-stone-800 focus:rounded focus:bg-stone-100 focus:px-1.5 focus:outline-none print:text-[11px] print:text-black"
            />
          </div>

          {/* Per-Pass Play, Branching & Modulation Controls */}
          <div className="flex flex-wrap items-center gap-1.5 print:hidden">
            <button
              type="button"
              onClick={() =>
                isThisPassPlaying
                  ? handleStopPlayback()
                  : playLines(collectLinesFromPass(passObj), passObj.label)
              }
              className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-bold ${
                isThisPassPlaying
                  ? 'border-emerald-600 bg-emerald-600 text-white'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
              }`}
            >
              {isThisPassPlaying ? (
                <>
                  <Square className="h-2.5 w-2.5 fill-current" />
                  <span>Stop Pass</span>
                </>
              ) : (
                <>
                  <Play className="h-2.5 w-2.5 fill-current" />
                  <span>Play Pass</span>
                </>
              )}
            </button>

            <label className="inline-flex items-center gap-1 rounded border border-stone-200 bg-stone-50 px-2 py-0.5 text-[11px] text-stone-600">
              <span>Key:</span>
              <select
                value={effectivePassKey}
                onChange={(e) => handleTransposeSinglePass(passObj, e.target.value)}
                className="bg-transparent font-semibold text-stone-900 focus:outline-none"
              >
                {COMMON_KEYS.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              onClick={() => handleDuplicatePass(passObj, 0)}
              title="Duplicate this pass to test a variation"
              className="inline-flex items-center gap-1 rounded border border-stone-200 bg-white px-2 py-0.5 text-[11px] font-medium text-stone-700 hover:bg-stone-100"
            >
              <Copy className="h-3 w-3" />
              <span>Duplicate</span>
            </button>

            <button
              type="button"
              onClick={() => handleDuplicatePass(passObj, -3)}
              title="Duplicate this pass transposed down a minor 3rd (e.g. Eb -> C mod)"
              className="inline-flex items-center gap-1 rounded border border-indigo-200 bg-indigo-50/70 px-2 py-0.5 text-[11px] font-medium text-indigo-800 hover:bg-indigo-100"
            >
              <ArrowLeftRight className="h-3 w-3" />
              <span>
                Branch → {transposeKeyLabel(effectivePassKey, -3).replace(' Major', '')} Mod
              </span>
            </button>

            {song.passes.length > 1 && (
              <button
                type="button"
                onClick={() =>
                  updateActiveSong((prev) => ({
                    ...prev,
                    passes: prev.passes.filter((p) => p.id !== passObj.id),
                  }))
                }
                title="Delete pass"
                className="rounded p-1 text-stone-400 hover:bg-rose-50 hover:text-rose-600"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Sections within Pass */}
        <div className="space-y-4 print:space-y-2">
          {passObj.sections.map((sec) => (
            <div key={sec.id} className="cs-section-block">
              <div className="mb-1 flex items-center justify-between gap-2">
                <input
                  type="text"
                  value={sec.label}
                  onChange={(e) =>
                    updateActiveSong((prev) => ({
                      ...prev,
                      passes: prev.passes.map((p) =>
                        p.id !== passObj.id
                          ? p
                          : {
                              ...p,
                              sections: p.sections.map((s) =>
                                s.id === sec.id ? { ...s, label: e.target.value } : s
                              ),
                            }
                      ),
                    }))
                  }
                  aria-label="Section label"
                  className="bg-transparent text-[11px] font-bold tracking-widest text-indigo-700 focus:rounded focus:bg-stone-100 focus:px-1 focus:outline-none print:text-[10px] print:text-stone-700"
                />

                <div className="flex items-center gap-1 print:hidden">
                  <button
                    type="button"
                    onClick={() => handleDuplicateSection(passObj.id, sec)}
                    className="rounded px-1.5 py-0.5 text-[11px] text-stone-500 hover:bg-stone-100 hover:text-stone-800"
                  >
                    Branch Section
                  </button>
                  {passObj.sections.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        updateActiveSong((prev) => ({
                          ...prev,
                          passes: prev.passes.map((p) =>
                            p.id !== passObj.id
                              ? p
                              : {
                                  ...p,
                                  sections: p.sections.filter((s) => s.id !== sec.id),
                                }
                          ),
                        }))
                      }
                      className="rounded px-1.5 py-0.5 text-[11px] text-stone-400 hover:text-rose-600"
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>

              <div className="space-y-1.5 print:space-y-1">
                {sec.lines.map((line, lineIdx) => (
                  <LyricLineRow
                    key={line.id}
                    line={line}
                    songKey={effectivePassKey}
                    footnotes={song.footnotes}
                    playingChordId={playingChordId}
                    isLinePlaying={playingLineId === line.id}
                    onPlayLine={(targetLine, variant) =>
                      playLines([targetLine], `Line: ${targetLine.id}`, variant)
                    }
                    onStopPlayback={handleStopPlayback}
                    onUpdateLine={(updater) =>
                      updateSpecificLine(passObj.id, sec.id, line.id, updater)
                    }
                    onUpsertFootnote={upsertFootnote}
                    onInsertLineBelow={() => {
                      const newLine: LyricLine = {
                        id: makeId('line'),
                        lineNumber: `Line ${sec.lines.length + 1}`,
                        lyrics: 'New lyric phrase...',
                        chords: [],
                      };
                      updateActiveSong((prev) => ({
                        ...prev,
                        passes: prev.passes.map((p) =>
                          p.id !== passObj.id
                            ? p
                            : {
                                ...p,
                                sections: p.sections.map((s) => {
                                  if (s.id !== sec.id) return s;
                                  const copy = [...s.lines];
                                  copy.splice(lineIdx + 1, 0, newLine);
                                  return { ...s, lines: copy };
                                }),
                              }
                        ),
                      }));
                    }}
                    onDeleteLine={
                      sec.lines.length > 1
                        ? () =>
                            updateActiveSong((prev) => ({
                              ...prev,
                              passes: prev.passes.map((p) =>
                                p.id !== passObj.id
                                  ? p
                                  : {
                                      ...p,
                                      sections: p.sections.map((s) =>
                                        s.id !== sec.id
                                          ? s
                                          : {
                                              ...s,
                                              lines: s.lines.filter((l) => l.id !== line.id),
                                            }
                                      ),
                                    }
                              ),
                            }))
                        : undefined
                    }
                  />
                ))}
              </div>
            </div>
          ))}
        </div>

        {/* Add Section Button inside Pass */}
        <div className="mt-3 border-t border-dashed border-stone-200 pt-2 print:hidden">
          <button
            type="button"
            onClick={() =>
              updateActiveSong((prev) => ({
                ...prev,
                passes: prev.passes.map((p) =>
                  p.id !== passObj.id
                    ? p
                    : {
                        ...p,
                        sections: [
                          ...p.sections,
                          {
                            id: makeId('sec'),
                            label: `SECTION ${p.sections.length + 1}`,
                            lines: [
                              {
                                id: makeId('line'),
                                lineNumber: 'Line 1',
                                lyrics: 'Tap any syllable to build a chord...',
                                chords: [],
                              },
                            ],
                          },
                        ],
                      }
                ),
              }))
            }
            className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-stone-500 hover:bg-stone-100 hover:text-stone-800"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Section</span>
          </button>
        </div>
      </section>
    );
  };

  const focusedPass = song.passes.find((p) => p.id === focusedPassId) ?? song.passes[0];
  const compareRightPass =
    song.passes.find((p) => p.id === compareRightPassId) ?? song.passes[1] ?? song.passes[0];

  return (
    <div className="min-h-screen bg-stone-100 text-stone-900 print:min-h-0 print:bg-white">
      {/* STICKY WORKSPACE TOOLBAR */}
      <header className="sticky top-0 z-30 border-b border-stone-200 bg-white/95 backdrop-blur-xs print:hidden">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-3 py-2.5 sm:px-6">
          {/* Brand + Song Picker + Seed/Import */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 pr-1">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-stone-900 text-white">
                <Music className="h-4 w-4" />
              </div>
              <span className="text-sm font-extrabold tracking-tight text-stone-900">
                ChordSketch
              </span>
            </div>

            <div
              role="tablist"
              aria-label="Workspace mode"
              className="inline-flex items-center rounded-lg border border-stone-200 bg-stone-100 p-0.5 text-xs"
            >
              <button
                type="button"
                role="tab"
                aria-selected={workspaceMode === 'sheet'}
                data-testid="tab-lead-sheet"
                onClick={() => setWorkspaceMode('sheet')}
                className={`rounded-md px-2.5 py-1 font-semibold transition-colors ${
                  workspaceMode === 'sheet'
                    ? 'bg-white text-stone-950 shadow-2xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                Lead Sheet
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={workspaceMode === 'freeplay'}
                data-testid="tab-free-play"
                onClick={() => {
                  handleStopPlayback();
                  setWorkspaceMode('freeplay');
                }}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold transition-colors ${
                  workspaceMode === 'freeplay'
                    ? 'bg-indigo-600 text-white shadow-2xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                <Piano className="h-3.5 w-3.5" />
                <span>Free Play</span>
              </button>
            </div>

            <select
              aria-label="Active Song"
              value={song.id}
              onChange={(e) => setActiveSongId(e.target.value)}
              className="max-w-[170px] truncate rounded-md border border-stone-300 bg-stone-50 px-2.5 py-1 text-xs font-semibold text-stone-800 focus:border-indigo-500 focus:outline-none sm:max-w-[220px]"
            >
              {songs.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title} ({s.key.replace(' Major', '')})
                </option>
              ))}
            </select>

            <button
              type="button"
              data-testid="open-song-manager-btn"
              onClick={() => setManageModalOpen(true)}
              title="Manage, rename, or delete saved sheets"
              className="inline-flex items-center gap-1 rounded-md border border-stone-300 bg-white px-2.5 py-1 text-xs font-semibold text-stone-800 hover:bg-stone-50"
            >
              <FolderKanban className="h-3.5 w-3.5 text-stone-600" />
              <span>Manage ({songs.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setSeedModalOpen(true)}
              className="inline-flex items-center gap-1 rounded-md border border-stone-300 bg-white px-2.5 py-1 text-xs font-semibold text-stone-800 hover:bg-stone-50"
            >
              <FilePlus2 className="h-3.5 w-3.5 text-indigo-600" />
              <span>Seed / Import</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const blank = createBlankSong();
                setSongs((prev) => [blank, ...prev]);
                setActiveSongId(blank.id);
              }}
              title="Create blank sheet"
              className="rounded-md border border-stone-200 px-2 py-1 text-xs font-medium text-stone-600 hover:bg-stone-50"
            >
              + Blank
            </button>
          </div>

          {/* Center: Play Synth Transport + Chord Lookup Tool */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50/70 p-0.5 pr-2">
              <button
                type="button"
                data-testid="play-sheet-btn"
                onClick={handlePlayWholeSheet}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-bold shadow-2xs ${
                  playingScopeLabel
                    ? 'bg-rose-600 text-white hover:bg-rose-700'
                    : 'bg-emerald-600 text-white hover:bg-emerald-700'
                }`}
              >
                {playingScopeLabel ? (
                  <>
                    <Square className="h-3 w-3 fill-current" />
                    <span>Stop</span>
                  </>
                ) : (
                  <>
                    <Play className="h-3 w-3 fill-current" />
                    <span>Play Sheet</span>
                  </>
                )}
              </button>

              {songHasAlternates(song) && (
                <div
                  title="Choose whether Play Sheet / Play Pass uses 1st-pass chords or Alt rows & [Sub] chords"
                  className="inline-flex rounded border border-emerald-300 bg-white p-0.5 text-[11px]"
                >
                  <button
                    type="button"
                    onClick={() => setPlaybackVariant('main')}
                    className={`rounded px-1.5 py-0.5 font-bold ${
                      playbackVariant === 'main'
                        ? 'bg-emerald-600 text-white'
                        : 'text-stone-600 hover:text-stone-900'
                    }`}
                  >
                    1st
                  </button>
                  <button
                    type="button"
                    data-testid="play-variant-alt-btn"
                    onClick={() => setPlaybackVariant('alt')}
                    className={`rounded px-1.5 py-0.5 font-bold ${
                      playbackVariant === 'alt'
                        ? 'bg-violet-600 text-white'
                        : 'text-violet-700 hover:text-violet-950'
                    }`}
                  >
                    Alt
                  </button>
                </div>
              )}

              <label className="inline-flex items-center gap-1 pl-1 text-[11px] font-semibold text-emerald-950">
                <span>BPM</span>
                <input
                  type="number"
                  min={40}
                  max={180}
                  value={bpm}
                  onChange={(e) =>
                    updateActiveSong((prev) => ({
                      ...prev,
                      bpm: Math.max(40, Math.min(180, Number(e.target.value) || 76)),
                    }))
                  }
                  className="w-12 rounded border border-emerald-300 bg-white px-1 py-0.5 text-center font-mono text-xs font-bold text-stone-900 focus:outline-none"
                />
              </label>
            </div>

            <button
              type="button"
              data-testid="open-chord-lookup-btn"
              onClick={() => setLookupModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-900 hover:bg-indigo-100"
            >
              <Search className="h-3.5 w-3.5 text-indigo-600" />
              <span>Chord Lookup</span>
            </button>
          </div>

          {/* Right: Undo/Redo + Transpose + Save Status + History + Print/Export */}
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="inline-flex items-center rounded-md border border-stone-200 bg-white">
              <button
                type="button"
                data-testid="undo-btn"
                disabled={undoStack.length === 0}
                onClick={handleUndo}
                title="Undo last change (Ctrl+Z)"
                className="inline-flex items-center gap-1 rounded-l-md px-2 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-100 disabled:opacity-35"
              >
                <Undo2 className="h-3.5 w-3.5" />
                <span>Undo</span>
                {undoStack.length > 0 && (
                  <span className="rounded-full bg-indigo-50 px-1 text-[10px] font-bold text-indigo-700">
                    {undoStack.length}
                  </span>
                )}
              </button>
              <button
                type="button"
                data-testid="redo-btn"
                disabled={redoStack.length === 0}
                onClick={handleRedo}
                title="Redo change (Ctrl+Shift+Z / Ctrl+Y)"
                className="inline-flex items-center gap-1 rounded-r-md border-l border-stone-200 px-2 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-100 disabled:opacity-35"
              >
                <Redo2 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Redo</span>
              </button>
            </div>

            <div className="inline-flex items-center rounded-md border border-stone-200 bg-stone-50 px-1.5 py-0.5 text-xs">
              <button
                type="button"
                onClick={() => handleStepTransposeSong(-1)}
                title="Transpose down 1 semitone"
                className="rounded px-1.5 py-0.5 font-bold text-stone-700 hover:bg-stone-200"
              >
                ♭
              </button>
              <select
                aria-label="Transpose Song Key"
                value={
                  COMMON_KEYS.includes(song.key as (typeof COMMON_KEYS)[number])
                    ? song.key
                    : 'Eb Major'
                }
                onChange={(e) => handleTransposeSongToKey(e.target.value)}
                className="bg-transparent px-1 font-semibold text-stone-900 focus:outline-none"
              >
                {COMMON_KEYS.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => handleStepTransposeSong(1)}
                title="Transpose up 1 semitone"
                className="rounded px-1.5 py-0.5 font-bold text-stone-700 hover:bg-stone-200"
              >
                ♯
              </button>
            </div>

            <button
              type="button"
              data-testid="disk-save-status-btn"
              onClick={async () => {
                setDiskSaveInfo((prev) => ({ ...prev, state: 'saving' }));
                const res = await saveSongLibrary(songs, activeSongId);
                setDiskSaveInfo({
                  state: res.ok ? 'saved' : 'offline',
                  savedAt: res.savedAt,
                  pathHint: res.activeFile || res.sheetsDir || 'sheets',
                });
                if (res.ok) {
                  flashStatus('success', `Saved to disk: ${res.activeFile || res.sheetsDir}`);
                }
              }}
              title={`Auto-saving to disk: ${diskSaveInfo.pathHint || 'sheets'} (click to flush now)`}
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-semibold ${
                diskSaveInfo.state === 'saved'
                  ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900 hover:bg-emerald-100'
                  : diskSaveInfo.state === 'saving'
                    ? 'border-amber-200 bg-amber-50 text-amber-900'
                    : 'border-stone-200 bg-white text-stone-600'
              }`}
            >
              {diskSaveInfo.state === 'saved' ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
              ) : (
                <HardDrive className="h-3.5 w-3.5 text-stone-500" />
              )}
              <span>
                {diskSaveInfo.state === 'saving'
                  ? 'Saving...'
                  : diskSaveInfo.state === 'saved'
                    ? 'Saved'
                    : 'Auto-save'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setHistoryOpen(true)}
              title="Version History Snapshots"
              className="inline-flex items-center gap-1 rounded-md border border-stone-200 bg-white px-2.5 py-1 text-xs font-medium text-stone-700 hover:bg-stone-50"
            >
              <History className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">History</span>
              {snapshots.length > 0 && (
                <span className="rounded-full bg-stone-100 px-1.5 text-[10px] font-bold text-stone-600">
                  {snapshots.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1 rounded-md bg-stone-900 px-2.5 py-1 text-xs font-semibold text-white hover:bg-stone-800"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Print / PDF</span>
            </button>

            <div ref={exportMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setExportMenuOpen((v) => !v)}
                className="inline-flex items-center gap-1 rounded-md border border-stone-300 bg-white px-2.5 py-1 text-xs font-semibold text-stone-800 hover:bg-stone-50"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export</span>
              </button>

              {exportMenuOpen && (
                <div className="absolute right-0 mt-1.5 w-52 rounded-lg border border-stone-200 bg-white p-1.5 shadow-xl">
                  <button
                    type="button"
                    onClick={() => {
                      setExportMenuOpen(false);
                      window.print();
                    }}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-stone-800 hover:bg-stone-100"
                  >
                    <Printer className="h-3.5 w-3.5 text-stone-500" />
                    1-Page Print / PDF Sheet
                  </button>
                  <button
                    type="button"
                    onClick={handleExportChordPro}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-stone-800 hover:bg-stone-100"
                  >
                    <FileCode2 className="h-3.5 w-3.5 text-indigo-600" />
                    Download ChordPro (.cho)
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyChordPro}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-stone-800 hover:bg-stone-100"
                  >
                    <Copy className="h-3.5 w-3.5 text-stone-500" />
                    Copy ChordPro Text
                  </button>
                  <button
                    type="button"
                    onClick={handleExportJson}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-stone-800 hover:bg-stone-100"
                  >
                    <FileJson className="h-3.5 w-3.5 text-emerald-600" />
                    Download JSON Backup
                  </button>
                  <hr className="my-1 border-stone-100" />
                  <button
                    type="button"
                    onClick={async () => {
                      setExportMenuOpen(false);
                      await recordSnapshot('Before resetting starter hymn');
                      const fresh = createStarterSong();
                      setSongs((prev) => {
                        const others = prev.filter((s) => s.id !== fresh.id);
                        return [fresh, ...others];
                      });
                      setActiveSongId(fresh.id);
                      flashStatus('info', 'Reset starter TERRA BEATA sheet.');
                    }}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-stone-600 hover:bg-stone-100"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reload Starter Hymn
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Status Notification Strip */}
        {statusMessage && (
          <div
            className={`border-t px-4 py-1.5 text-xs font-medium ${
              statusMessage.kind === 'error'
                ? 'border-rose-200 bg-rose-50 text-rose-900'
                : statusMessage.kind === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-indigo-100 bg-indigo-50/80 text-indigo-900'
            }`}
          >
            <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
              <span>{statusMessage.text}</span>
              <button
                type="button"
                onClick={() => setStatusMessage(null)}
                className="text-[11px] underline opacity-75 hover:opacity-100"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}
      </header>

      {/* MAIN WORKSPACE */}
      <main className="cs-print-sheet mx-auto max-w-6xl px-3 py-5 sm:px-6 print:max-w-none print:p-0">
        {workspaceMode === 'freeplay' ? (
          <FreePlayPanel songKey={song.key} />
        ) : (
        <>
        {/* Engraved Lead Sheet Header */}
        <div className="cs-sheet-header mb-4 rounded-xl border border-stone-200 bg-white px-5 py-4 shadow-xs print:mb-3 print:rounded-none print:border-x-0 print:border-t-0 print:border-b-2 print:border-black print:px-0 print:py-1.5 print:shadow-none">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end print:flex-row print:items-baseline">
            <div className="min-w-0 flex-1">
              <input
                type="text"
                value={song.title}
                onChange={(e) => updateActiveSong((prev) => ({ ...prev, title: e.target.value }))}
                aria-label="Song title"
                placeholder="Song Title"
                className="w-full bg-transparent font-serif text-2xl font-bold tracking-tight text-stone-950 focus:rounded focus:bg-stone-50 focus:px-1 focus:outline-none sm:text-3xl print:text-2xl print:text-black"
              />
              <input
                type="text"
                value={song.subtitle ?? ''}
                onChange={(e) =>
                  updateActiveSong((prev) => ({ ...prev, subtitle: e.target.value }))
                }
                aria-label="Song subtitle"
                placeholder="(Tune name / composer / arrangement note)"
                className="mt-0.5 w-full bg-transparent text-xs font-semibold tracking-wider text-stone-500 focus:rounded focus:bg-stone-50 focus:px-1 focus:outline-none print:text-[11px] print:text-stone-700"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs sm:justify-end print:gap-4 print:text-right">
              <div className="flex items-center gap-1.5 rounded-md bg-stone-100 px-2.5 py-1 print:bg-transparent print:p-0">
                <span className="font-semibold text-stone-500 uppercase print:text-stone-700">
                  Key:
                </span>
                <input
                  type="text"
                  value={song.key}
                  onChange={(e) => updateActiveSong((prev) => ({ ...prev, key: e.target.value }))}
                  aria-label="Key text"
                  className="w-24 bg-transparent font-bold text-stone-900 focus:outline-none print:w-auto print:text-black"
                />
              </div>

              <div className="flex items-center gap-1.5 rounded-md bg-stone-100 px-2.5 py-1 print:bg-transparent print:p-0">
                <span className="font-semibold text-stone-500 uppercase print:text-stone-700">
                  Meter:
                </span>
                <input
                  type="text"
                  value={song.timeSignature}
                  onChange={(e) =>
                    updateActiveSong((prev) => ({ ...prev, timeSignature: e.target.value }))
                  }
                  aria-label="Time signature"
                  className="w-36 bg-transparent font-bold text-stone-900 focus:outline-none print:w-auto print:text-black"
                />
              </div>
            </div>
          </div>

          {/* Pass Layout Switcher */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 pt-2.5 print:hidden">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setLayoutView('stacked')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold ${
                  layoutView === 'stacked'
                    ? 'bg-stone-900 text-white'
                    : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
                }`}
              >
                <Layers className="h-3.5 w-3.5" />
                <span>All Passes ({song.passes.length})</span>
              </button>

              <button
                type="button"
                onClick={() => setLayoutView('compare')}
                disabled={song.passes.length < 2}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold disabled:opacity-40 ${
                  layoutView === 'compare'
                    ? 'bg-stone-900 text-white'
                    : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
                }`}
              >
                <Columns2 className="h-3.5 w-3.5" />
                <span>Side-by-Side Compare</span>
              </button>

              {song.passes.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setFocusedPassId(p.id);
                    setLayoutView('single');
                  }}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                    layoutView === 'single' && focusedPass?.id === p.id
                      ? 'bg-indigo-600 text-white'
                      : 'bg-stone-50 text-stone-600 hover:bg-stone-200/70'
                  }`}
                >
                  {p.label.split('-')[0].trim()}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => handleDuplicatePass(song.passes[song.passes.length - 1], 0)}
              className="inline-flex items-center gap-1 rounded-md border border-stone-200 bg-white px-2.5 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-50"
            >
              <Plus className="h-3.5 w-3.5 text-indigo-600" />
              <span>New Pass / Variation</span>
            </button>
          </div>
        </div>

        {/* PASSES RENDERING AREA */}
        {layoutView === 'compare' && song.passes.length >= 2 ? (
          <div className="mb-6">
            <div className="mb-2 grid grid-cols-1 gap-4 lg:grid-cols-2 print:hidden">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-stone-500">Left Draft:</span>
                <select
                  value={focusedPass.id}
                  onChange={(e) => setFocusedPassId(e.target.value)}
                  className="rounded border border-stone-300 bg-white px-2 py-1 text-xs font-semibold"
                >
                  {song.passes.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-stone-500">Right Variation:</span>
                <select
                  value={compareRightPass.id}
                  onChange={(e) => setCompareRightPassId(e.target.value)}
                  className="rounded border border-stone-300 bg-white px-2 py-1 text-xs font-semibold"
                >
                  {song.passes.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 print:block">
              {renderPassCard(focusedPass)}
              {renderPassCard(compareRightPass)}
            </div>
          </div>
        ) : layoutView === 'single' && focusedPass ? (
          <div>{renderPassCard(focusedPass)}</div>
        ) : (
          <div>{song.passes.map((p) => renderPassCard(p))}</div>
        )}

        {/* PERFORMANCE & VOICING FOOTNOTES FOOTER */}
        <footer
          data-testid="footnotes-section"
          className={`cs-footnotes-footer rounded-xl border border-stone-200 bg-white p-4 shadow-xs sm:p-5 print:rounded-none print:border-x-0 print:border-b-0 print:border-t print:border-stone-800 print:px-0 print:py-2 print:shadow-none ${
            song.footnotes.length === 0 ? 'print:hidden' : ''
          }`}
        >
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-xs font-bold tracking-wider text-stone-700 uppercase print:text-[10px] print:text-black">
              Performance &amp; Voicing Notes
            </h3>
          </div>

          {song.footnotes.length > 0 && (
            <ul className="space-y-1.5 print:space-y-0.5">
              {song.footnotes.map((fn, idx) => (
                <li
                  key={`${fn.marker}-${idx}`}
                  className="cs-mono flex items-baseline gap-2 text-xs text-stone-800 print:text-[10.5px] print:text-black"
                >
                  <span className="min-w-[2.2ch] font-bold text-indigo-700 print:text-black">
                    {fn.marker}
                  </span>
                  <input
                    type="text"
                    value={fn.text}
                    onChange={(e) => {
                      const val = e.target.value;
                      updateActiveSong((prev) => ({
                        ...prev,
                        footnotes: prev.footnotes.map((item, i) =>
                          i === idx ? { ...item, text: val } : item
                        ),
                      }));
                    }}
                    aria-label={`Footnote ${fn.marker}`}
                    className="min-w-0 flex-1 bg-transparent py-0.5 text-stone-800 focus:rounded focus:bg-stone-100 focus:px-1.5 focus:outline-none print:text-black"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      updateActiveSong((prev) => ({
                        ...prev,
                        footnotes: prev.footnotes.filter((_, i) => i !== idx),
                      }))
                    }
                    title="Delete footnote"
                    className="rounded px-1 text-stone-400 hover:text-rose-600 print:hidden"
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}

          {/* Quick-Add Voicing Footnote Row */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!newFootnoteText.trim()) return;
              upsertFootnote(newFootnoteMarker || '*', newFootnoteText.trim());
              setNewFootnoteText('');
              setNewFootnoteMarker((prev) => (prev.startsWith('*') ? `${prev}*` : '*'));
            }}
            className="mt-3 flex flex-wrap items-center gap-2 border-t border-stone-100 pt-2.5 print:hidden"
          >
            <input
              type="text"
              value={newFootnoteMarker}
              onChange={(e) => setNewFootnoteMarker(e.target.value)}
              placeholder="*"
              aria-label="New footnote marker"
              className="cs-mono w-14 rounded border border-stone-300 px-2 py-1 text-center text-xs font-bold text-indigo-700 focus:border-indigo-500 focus:outline-none"
            />
            <input
              type="text"
              value={newFootnoteText}
              onChange={(e) => setNewFootnoteText(e.target.value)}
              placeholder="Add voicing note, e.g. *D/F# = F# bass, RH: D-B-Bb-D -> G7"
              className="cs-mono min-w-[200px] flex-1 rounded border border-stone-300 px-2.5 py-1 text-xs text-stone-900 focus:border-indigo-500 focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-md bg-stone-900 px-3 py-1 text-xs font-semibold text-white hover:bg-stone-800"
            >
              Add Note
            </button>
          </form>
        </footer>
        </>
        )}
      </main>

      {/* Modals & Drawers */}
      <SongManagerModal
        open={manageModalOpen}
        songs={songs}
        activeSongId={song.id}
        sheetsDirHint={diskSaveInfo.pathHint || 'sheets'}
        onClose={() => setManageModalOpen(false)}
        onSelectSong={(id) => setActiveSongId(id)}
        onRenameSong={(id, newTitle) =>
          setSongs((prev) =>
            prev.map((s) =>
              s.id === id ? { ...s, title: newTitle, updatedAt: new Date().toISOString() } : s
            )
          )
        }
        onDuplicateSong={handleDuplicateWholeSong}
        onDeleteSong={handleDeleteSong}
        onRemoveExactDuplicates={handleRemoveExactDuplicateSongs}
      />

      <ChordLookupModal
        open={lookupModalOpen}
        songKey={song.key}
        onClose={() => setLookupModalOpen(false)}
      />

      <SeedImportModal
        open={seedModalOpen}
        onClose={() => setSeedModalOpen(false)}
        onImportSong={handleImportNewSong}
      />

      <HistoryDrawer
        open={historyOpen}
        snapshots={snapshots}
        onClose={() => setHistoryOpen(false)}
        onSaveManualSnapshot={async () => {
          await recordSnapshot('Manual checkpoint');
          flashStatus('success', 'Saved checkpoint to archive.');
        }}
        onRestoreSnapshot={async (restoredSong, reason) => {
          await recordSnapshot(`Before restoring "${reason}"`);
          updateActiveSong(() => restoredSong);
          setHistoryOpen(false);
          flashStatus('info', `Restored snapshot: ${reason}`);
        }}
      />
    </div>
  );
}
