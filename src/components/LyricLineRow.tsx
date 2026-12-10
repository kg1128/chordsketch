'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  Layers,
  PencilLine,
  Piano,
  Play,
  Plus,
  Search,
  SlidersHorizontal,
  Square,
  StickyNote,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { ChordAnchor, Footnote, LyricLine } from '@/types/chordsketch';
import {
  lineHasAlternates,
  PlaybackVariant,
  playChordSymbolOnce,
  playMidiVoicing,
} from '@/lib/audio-engine';
import { computeChordLayout, getLineColumnCount, PositionedChord } from '@/lib/collision';
import {
  getSpellingPreferenceForKey,
  nextSyllableIndex,
  normalizeChordSymbol,
  parseChordInput,
} from '@/lib/music';
import { ChordBuilderPad } from './ChordBuilderPad';
import { ChordLookupPanel } from './ChordLookupModal';
import { ChordVoicingGuide } from './ChordVoicingGuide';

interface LyricLineRowProps {
  line: LyricLine;
  songKey: string;
  footnotes: Footnote[];
  playingChordId: string | null;
  isLinePlaying: boolean;
  onPlayLine: (line: LyricLine, variant: PlaybackVariant) => void;
  onStopPlayback: () => void;
  onUpdateLine: (updater: (prev: LyricLine) => LyricLine) => void;
  onUpsertFootnote: (marker: string, text: string) => void;
  onDeleteLine?: () => void;
  onInsertLineBelow?: () => void;
}

/** null = collapsed: only the Play section shows until a tool button is clicked. */
type EditorTab = 'builder' | 'lookup' | 'midi' | null;
type ChordLaneKind = 'main' | 'alt';

interface ActiveChordEditState {
  lane: ChordLaneKind;
  chordId: string | null; // null when creating a brand-new chord at `charIndex`
  charIndex: number;
  draftSymbol: string;
  draftAltSymbol: string;
  /** Option 2: true when Chord Builder / input is currently targeting stacked `[Sub]` (`altSymbol`) */
  editingSub: boolean;
  isPassing: boolean;
  isHold: boolean;
  footnoteRef: string;
  footnoteTextDraft: string;
  showFootnoteEditor: boolean;
  sheetNoteDraft: string;
  showSheetNote: boolean;
  tab: EditorTab;
}

const FOOTNOTE_MARKERS = ['*', '**', '***', '†', '#1', '#2', '#3'];

export function LyricLineRow({
  line,
  songKey,
  footnotes,
  playingChordId,
  isLinePlaying,
  onPlayLine,
  onStopPlayback,
  onUpdateLine,
  onUpsertFootnote,
  onDeleteLine,
  onInsertLineBelow,
}: LyricLineRowProps) {
  const rowRootRef = useRef<HTMLDivElement | null>(null);
  const measureSpanRef = useRef<HTMLSpanElement | null>(null);
  const editorPanelRef = useRef<HTMLDivElement | null>(null);
  const lyricsBoxRef = useRef<HTMLDivElement | null>(null);
  const pillInputRef = useRef<HTMLInputElement | null>(null);

  const [charWidthPx, setCharWidthPx] = useState<number>(8.4);
  const [selectedChordId, setSelectedChordId] = useState<string | null>(null);
  const [editor, setEditor] = useState<ActiveChordEditState | null>(null);
  const [isEditingLyrics, setIsEditingLyrics] = useState(false);
  const [lyricsDraft, setLyricsDraft] = useState(line.lyrics);

  const preferSharps = getSpellingPreferenceForKey(songKey) === 'sharps';

  const showAltLane = Boolean(
    line.hasAltLane || (line.altChords && line.altChords.length > 0)
  );
  const altChords = line.altChords ?? [];
  const hasStackedSubs = useMemo(
    () => line.chords.some((c) => Boolean(c.altSymbol)),
    [line.chords]
  );
  const hasAnyAlternates = lineHasAlternates(line);
  const sheetNotes = useMemo(
    () =>
      [
        ...line.chords.map((chord) => ({ chord, lane: 'main' as ChordLaneKind })),
        ...(line.altChords ?? []).map((chord) => ({ chord, lane: 'alt' as ChordLaneKind })),
      ]
        .filter(({ chord }) => Boolean(chord.sheetNote?.trim()))
        .sort((a, b) => a.chord.charIndex - b.chord.charIndex),
    [line.chords, line.altChords]
  );

  // Measure exact 1ch pixel width for click-in-lane column calculation
  useEffect(() => {
    const measure = () => {
      const el = measureSpanRef.current;
      if (!el) return;
      const w = el.getBoundingClientRect().width / 10;
      if (w > 2) setCharWidthPx(w);
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (measureSpanRef.current) ro.observe(measureSpanRef.current);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  const positionedMainChords = useMemo(() => computeChordLayout(line.chords), [line.chords]);
  const positionedAltChords = useMemo(() => computeChordLayout(altChords), [altChords]);

  const anchoredMainIndices = useMemo(
    () => new Set(line.chords.map((c) => c.charIndex)),
    [line.chords]
  );
  const anchoredAltIndices = useMemo(
    () => new Set(altChords.map((c) => c.charIndex)),
    [altChords]
  );

  const labelGutterCh = showAltLane ? 5 : 0;

  const totalCols = Math.max(
    getLineColumnCount(line.lyrics, line.chords, 12, altChords),
    editor ? editor.charIndex + 10 : 0
  );

  const getChordsForLane = (prev: LyricLine, lane: ChordLaneKind): ChordAnchor[] =>
    lane === 'alt' ? (prev.altChords ?? []) : prev.chords;

  const setChordsForLane = (
    prev: LyricLine,
    lane: ChordLaneKind,
    nextChords: ChordAnchor[]
  ): LyricLine =>
    lane === 'alt'
      ? { ...prev, hasAltLane: true, altChords: nextChords }
      : { ...prev, chords: nextChords };

  const buildAnchorFromEditState = (
    activeEd: ActiveChordEditState,
    rawMainOverride?: string,
    rawAltOverride?: string
  ): ChordAnchor | null => {
    const rawMain = (rawMainOverride ?? activeEd.draftSymbol).trim();
    if (!rawMain) return null;

    const parsedMain = parseChordInput(rawMain);
    if (!parsedMain.symbol) return null;

    const rawAlt = (rawAltOverride ?? activeEd.draftAltSymbol).trim();
    const parsedAltSymbol =
      activeEd.lane === 'main' && rawAlt ? parseChordInput(rawAlt).symbol : '';

    const targetCharIndex = Math.max(0, activeEd.charIndex);
    const finalPassing = parsedMain.isPassing ?? activeEd.isPassing;
    const finalHold = parsedMain.isHold ?? activeEd.isHold;
    const finalFnRef = activeEd.footnoteRef.trim() || undefined;

    if (finalFnRef && activeEd.footnoteTextDraft.trim()) {
      onUpsertFootnote(finalFnRef, activeEd.footnoteTextDraft.trim());
    }

    const savedId =
      activeEd.chordId ?? `ch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const prevChord = getChordsForLane(line, activeEd.lane).find((c) => c.id === savedId);
    const symbolUnchanged = prevChord?.symbol === parsedMain.symbol;

    return {
      id: savedId,
      symbol: parsedMain.symbol,
      ...(parsedAltSymbol ? { altSymbol: parsedAltSymbol } : {}),
      charIndex: targetCharIndex,
      ...(finalPassing ? { isPassing: true } : {}),
      ...(finalHold ? { isHold: true } : {}),
      ...(finalFnRef ? { footnoteRef: finalFnRef } : {}),
      ...(activeEd.sheetNoteDraft.trim() ? { sheetNote: activeEd.sheetNoteDraft.trim() } : {}),
      ...(typeof prevChord?.timeSec === 'number' ? { timeSec: prevChord.timeSec } : {}),
      ...(typeof prevChord?.durationSec === 'number'
        ? { durationSec: prevChord.durationSec }
        : {}),
      ...(symbolUnchanged && prevChord?.midiVoicing && prevChord.midiVoicing.length > 0
        ? { midiVoicing: prevChord.midiVoicing }
        : {}),
    };
  };

  const persistDraftIfNeeded = (activeEd: ActiveChordEditState) => {
    const built = buildAnchorFromEditState(activeEd);
    if (!built) return;

    onUpdateLine((prev) => {
      const list = getChordsForLane(prev, activeEd.lane);
      const others = list.filter((c) => c.id !== built.id);
      return setChordsForLane(
        prev,
        activeEd.lane,
        [...others, built].sort((a, b) => a.charIndex - b.charIndex)
      );
    });
  };

  const openEditorAtChar = (charIndex: number, lane: ChordLaneKind = 'main') => {
    if (editor && editor.charIndex === charIndex && editor.lane === lane) {
      commitEditor();
      return;
    }
    if (editor) {
      persistDraftIfNeeded(editor);
    }
    const sourceList = lane === 'alt' ? altChords : line.chords;
    const existing = sourceList.find((c) => c.charIndex === charIndex);
    if (existing) {
      openEditorForChord(existing, lane, true);
      return;
    }
    setSelectedChordId(null);
    setEditor({
      lane,
      chordId: null,
      charIndex,
      draftSymbol: '',
      draftAltSymbol: '',
      editingSub: false,
      isPassing: false,
      isHold: false,
      footnoteRef: '',
      footnoteTextDraft: '',
      showFootnoteEditor: false,
      sheetNoteDraft: '',
      showSheetNote: false,
      tab: 'builder',
    });
  };

  const openEditorForChord = (
    ch: ChordAnchor,
    lane: ChordLaneKind = 'main',
    skipFlush = false
  ) => {
    if (!skipFlush && editor && editor.chordId === ch.id && editor.lane === lane) {
      commitEditor();
      return;
    }
    if (!skipFlush && editor) {
      persistDraftIfNeeded(editor);
    }
    setSelectedChordId(ch.id);
    if (ch.midiVoicing && ch.midiVoicing.length > 0) {
      playMidiVoicing(ch.midiVoicing, 1.2);
    } else {
      playChordSymbolOnce(ch.symbol, 1.05);
    }
    const fnObj = footnotes.find((f) => f.marker === ch.footnoteRef);
    setEditor({
      lane,
      chordId: ch.id,
      charIndex: ch.charIndex,
      draftSymbol: ch.symbol,
      draftAltSymbol: ch.altSymbol ?? '',
      editingSub: false,
      isPassing: Boolean(ch.isPassing),
      isHold: Boolean(ch.isHold),
      footnoteRef: ch.footnoteRef ?? '',
      footnoteTextDraft: fnObj?.text ?? '',
      showFootnoteEditor: Boolean(ch.footnoteRef),
      sheetNoteDraft: ch.sheetNote ?? '',
      showSheetNote: Boolean(ch.sheetNote),
      tab: null,
    });
  };

  const commitEditor = (
    overridePickedSymbol?: string,
    jumpDirection?: 1 | -1
  ) => {
    if (!editor) return;
    const targetCharIndex = Math.max(0, editor.charIndex);

    const nextMain =
      overridePickedSymbol !== undefined && !editor.editingSub
        ? overridePickedSymbol
        : editor.draftSymbol;
    const nextAlt =
      overridePickedSymbol !== undefined && editor.editingSub
        ? overridePickedSymbol
        : editor.draftAltSymbol;

    if (!nextMain.trim()) {
      if (editor.chordId) {
        const idToRemove = editor.chordId;
        const targetLane = editor.lane;
        onUpdateLine((prev) =>
          setChordsForLane(
            prev,
            targetLane,
            getChordsForLane(prev, targetLane).filter((c) => c.id !== idToRemove)
          )
        );
      }
      if (jumpDirection) {
        const nextIdx = nextSyllableIndex(line.lyrics, targetCharIndex, jumpDirection);
        openEditorAtChar(nextIdx, editor.lane);
      } else {
        setEditor(null);
      }
      return;
    }

    const built = buildAnchorFromEditState(editor, nextMain, nextAlt);
    if (!built) {
      setEditor(null);
      return;
    }

    const targetLane = editor.lane;
    onUpdateLine((prev) => {
      const others = getChordsForLane(prev, targetLane).filter((c) => c.id !== built.id);
      return setChordsForLane(
        prev,
        targetLane,
        [...others, built].sort((a, b) => a.charIndex - b.charIndex)
      );
    });

    setSelectedChordId(built.id);

    if (jumpDirection) {
      const nextIdx = nextSyllableIndex(line.lyrics, targetCharIndex, jumpDirection);
      const sourceList = targetLane === 'alt' ? altChords : line.chords;
      const existingNext = sourceList.find((c) => c.charIndex === nextIdx && c.id !== built.id);
      if (existingNext) {
        openEditorForChord(existingNext, targetLane, true);
      } else {
        setEditor({
          lane: targetLane,
          chordId: null,
          charIndex: nextIdx,
          draftSymbol: '',
          draftAltSymbol: '',
          editingSub: false,
          isPassing: false,
          isHold: false,
          footnoteRef: '',
          footnoteTextDraft: '',
          showFootnoteEditor: false,
          sheetNoteDraft: '',
          showSheetNote: false,
          tab: editor.tab,
        });
      }
    } else {
      setEditor(null);
    }
  };

  const nudgeChordById = (chordId: string, lane: ChordLaneKind, delta: number) => {
    onUpdateLine((prev) =>
      setChordsForLane(
        prev,
        lane,
        getChordsForLane(prev, lane)
          .map((c) => (c.id === chordId ? { ...c, charIndex: Math.max(0, c.charIndex + delta) } : c))
          .sort((a, b) => a.charIndex - b.charIndex)
      )
    );
  };

  const nudgeActiveEditor = (delta: number) => {
    if (!editor) return;
    const nextIdx = Math.max(0, editor.charIndex + delta);
    setEditor({ ...editor, charIndex: nextIdx });
    if (editor.chordId) {
      nudgeChordById(editor.chordId, editor.lane, delta);
    }
  };

  const toggleChordFlag = (
    chordId: string,
    lane: ChordLaneKind,
    field: 'isPassing' | 'isHold'
  ) => {
    onUpdateLine((prev) =>
      setChordsForLane(
        prev,
        lane,
        getChordsForLane(prev, lane).map((c) =>
          c.id === chordId ? { ...c, [field]: !c[field] } : c
        )
      )
    );
  };

  const removeChord = (chordId: string, lane: ChordLaneKind) => {
    onUpdateLine((prev) =>
      setChordsForLane(
        prev,
        lane,
        getChordsForLane(prev, lane).filter((c) => c.id !== chordId)
      )
    );
    if (selectedChordId === chordId) setSelectedChordId(null);
    if (editor?.chordId === chordId) setEditor(null);
  };

  const handleChipKeyDown = (e: React.KeyboardEvent, ch: ChordAnchor, lane: ChordLaneKind) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      nudgeChordById(ch.id, lane, -1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      nudgeChordById(ch.id, lane, 1);
    } else if (e.key === 'p' || e.key === 'P') {
      e.preventDefault();
      toggleChordFlag(ch.id, lane, 'isPassing');
    } else if (e.key === 'h' || e.key === 'H') {
      e.preventDefault();
      toggleChordFlag(ch.id, lane, 'isHold');
    } else if (e.key === ' ') {
      e.preventDefault();
      playChordSymbolOnce(ch.symbol, 1.25);
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      removeChord(ch.id, lane);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      openEditorForChord(ch, lane);
    }
  };

  const activeInputValue = editor
    ? editor.editingSub
      ? editor.draftAltSymbol
      : editor.draftSymbol
    : '';

  const setActiveInputValue = (val: string) => {
    if (!editor) return;
    if (editor.editingSub) {
      setEditor({ ...editor, draftAltSymbol: val });
    } else {
      setEditor({ ...editor, draftSymbol: val });
    }
  };

  const handlePillInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!editor) return;
    if (e.altKey && e.key === 'ArrowLeft') {
      e.preventDefault();
      nudgeActiveEditor(-1);
      return;
    }
    if (e.altKey && e.key === 'ArrowRight') {
      e.preventDefault();
      nudgeActiveEditor(1);
      return;
    }
    if (e.altKey && (e.key === 'p' || e.key === 'P')) {
      e.preventDefault();
      setEditor({ ...editor, isPassing: !editor.isPassing });
      return;
    }
    if (e.altKey && (e.key === 'h' || e.key === 'H')) {
      e.preventDefault();
      setEditor({ ...editor, isHold: !editor.isHold });
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      commitEditor(undefined, e.shiftKey ? -1 : 1);
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      commitEditor(undefined, 1);
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      setEditor(null);
      return;
    }
    if (e.key === 'Delete' && activeInputValue === '' && editor.chordId && !editor.editingSub) {
      e.preventDefault();
      removeChord(editor.chordId, editor.lane);
    }
  };

  const saveLyricsEdit = () => {
    onUpdateLine((prev) => ({
      ...prev,
      lyrics: lyricsDraft,
    }));
    setIsEditingLyrics(false);
  };

  // Click anywhere outside the open chord editor or lyric editor to save & close immediately
  const commitOnOutsideRef = useRef<() => void>(() => {});
  commitOnOutsideRef.current = () => {
    commitEditor();
    setSelectedChordId(null);
  };

  const saveLyricsOnOutsideRef = useRef<() => void>(() => {});
  saveLyricsOnOutsideRef.current = () => {
    saveLyricsEdit();
  };

  useEffect(() => {
    if (!editor) return;
    const handleOutsidePointer = (e: MouseEvent | TouchEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (editorPanelRef.current?.contains(target)) return;
      if (
        rowRootRef.current?.contains(target) &&
        (target.closest('[data-char-index]') ||
          target.closest('[data-testid^="chord-chip-"]') ||
          target.closest('[data-testid="chord-lane"]') ||
          target.closest('[data-testid="alt-chord-lane"]'))
      ) {
        return;
      }
      commitOnOutsideRef.current();
    };
    document.addEventListener('mousedown', handleOutsidePointer);
    document.addEventListener('touchstart', handleOutsidePointer, { passive: true });
    return () => {
      document.removeEventListener('mousedown', handleOutsidePointer);
      document.removeEventListener('touchstart', handleOutsidePointer);
    };
  }, [Boolean(editor)]);

  useEffect(() => {
    if (!isEditingLyrics) return;
    const handleOutsideLyrics = (e: MouseEvent | TouchEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (lyricsBoxRef.current?.contains(target)) return;
      saveLyricsOnOutsideRef.current();
    };
    document.addEventListener('mousedown', handleOutsideLyrics);
    document.addEventListener('touchstart', handleOutsideLyrics, { passive: true });
    return () => {
      document.removeEventListener('mousedown', handleOutsideLyrics);
      document.removeEventListener('touchstart', handleOutsideLyrics);
    };
  }, [isEditingLyrics]);

  const normalizedPreview = activeInputValue.trim()
    ? normalizeChordSymbol(activeInputValue.trim())
    : '';

  const renderPositionedChip = (item: PositionedChord, lane: ChordLaneKind) => {
    const { chord, anchorCh, displayCh, isDisplaced, showLeaderTick } = item;
    const isSelected =
      selectedChordId === chord.id || (editor?.chordId === chord.id && editor?.lane === lane);
    const isPlayingNow = playingChordId === chord.id;
    const shiftCh = displayCh - anchorCh;

    return (
      <React.Fragment key={chord.id}>
        {showLeaderTick && (
          <span
            aria-hidden="true"
            style={{
              left: `${labelGutterCh + anchorCh + 0.5}ch`,
              width: isDisplaced ? `${Math.max(0.4, shiftCh)}ch` : '1px',
            }}
            className={`cs-leader-tick pointer-events-none absolute bottom-0 h-2 ${
              isDisplaced
                ? 'border-b border-l border-amber-500/80 print:border-stone-500'
                : 'bg-stone-300/90 print:bg-stone-400'
            }`}
          />
        )}

        <button
          type="button"
          data-testid={`chord-chip-${chord.symbol}`}
          style={{ left: `${labelGutterCh + displayCh}ch` }}
          onClick={(e) => {
            e.stopPropagation();
            openEditorForChord(chord, lane);
          }}
          onKeyDown={(e) => handleChipKeyDown(e, chord, lane)}
          title={
            chord.altSymbol
              ? `${chord.symbol} [Sub: ${chord.altSymbol}] at col ${chord.charIndex}`
              : `${chord.symbol} at col ${chord.charIndex}`
          }
          className={`cs-chord-chip absolute bottom-1.5 z-10 inline-flex cursor-pointer flex-col items-start rounded px-1 py-0.5 text-left leading-none whitespace-nowrap focus:outline-none ${
            isPlayingNow
              ? 'bg-emerald-600 text-white shadow-md ring-2 ring-emerald-300 print:bg-transparent print:text-black print:ring-0'
              : isSelected
                ? 'bg-indigo-600 text-white shadow-sm ring-2 ring-indigo-300 print:bg-transparent print:text-black print:ring-0'
                : lane === 'alt'
                  ? 'bg-violet-100/85 text-violet-950 hover:bg-violet-200/80 print:bg-transparent print:text-stone-800'
                  : chord.isPassing
                    ? 'bg-stone-100/90 text-stone-700 hover:bg-indigo-50 hover:text-indigo-900 print:bg-transparent print:text-stone-800'
                    : 'bg-amber-50/70 text-stone-900 hover:bg-indigo-50 hover:text-indigo-950 print:bg-transparent print:text-black'
          }`}
        >
          {/* Option 2: Real-Book Stacked Substitute Chord directly above main chord */}
          {chord.altSymbol && (
            <span
              data-testid={`chord-sub-${chord.altSymbol}`}
              className={`mb-0.5 text-[11px] font-bold italic ${
                isSelected || isPlayingNow
                  ? 'text-amber-200 print:text-stone-700'
                  : 'text-violet-700 print:text-stone-700'
              }`}
            >
              [{chord.altSymbol}]
            </span>
          )}

          <span className="inline-flex items-baseline gap-0.5">
            <span
              className={`font-bold tracking-tight ${
                lane === 'alt'
                  ? 'text-[12.5px] italic'
                  : chord.isPassing
                    ? 'text-[12.5px] font-semibold italic'
                    : 'text-[13.5px]'
              }`}
            >
              {chord.symbol}
            </span>

            {chord.footnoteRef && (
              <sup
                className={`ml-0.5 text-[10px] font-bold ${
                  isSelected || isPlayingNow
                    ? 'text-amber-200 print:text-black'
                    : 'text-indigo-700 print:text-black'
                }`}
              >
                {chord.footnoteRef}
              </sup>
            )}

            {chord.isPassing && (
              <span
                className={`ml-0.5 text-[10px] font-normal italic ${
                  isSelected || isPlayingNow
                    ? 'text-indigo-100 print:text-stone-700'
                    : 'text-stone-500 print:text-stone-700'
                }`}
              >
                (pass)
              </span>
            )}

            {chord.isHold && (
              <span
                className={`ml-0.5 text-[10px] font-normal ${
                  isSelected || isPlayingNow
                    ? 'text-indigo-100 print:text-stone-700'
                    : 'text-amber-800 print:text-stone-700'
                }`}
              >
                (hold...)
              </span>
            )}
          </span>
        </button>
      </React.Fragment>
    );
  };

  return (
    <div
      ref={rowRootRef}
      className={`cs-line-block group relative rounded-lg border px-2 py-1.5 transition-colors print:border-none print:p-0 ${
        isLinePlaying
          ? 'border-emerald-300 bg-emerald-50/35'
          : 'border-transparent hover:border-stone-200/90 hover:bg-stone-50/50'
      }`}
    >
      {/* Hidden 10ch ruler span to measure exact 1ch pixel width */}
      <span
        ref={measureSpanRef}
        aria-hidden="true"
        className="cs-mono pointer-events-none invisible absolute top-0 left-0 whitespace-pre select-none"
      >
        0123456789
      </span>

      {/* Top micro-row: Line label + Play (1st / Alt) + Alt Row / Lyrics controls */}
      <div className="mb-0.5 flex flex-wrap items-center justify-between gap-2 print:hidden">
        <div className="flex items-center gap-1.5">
          {line.lineNumber && (
            <span className="text-[11px] font-medium tracking-wide text-stone-400 uppercase select-none">
              {line.lineNumber}
            </span>
          )}

          {(line.chords.length > 0 || altChords.length > 0) && (
            <>
              {isLinePlaying ? (
                <button
                  type="button"
                  onClick={onStopPlayback}
                  className="inline-flex items-center gap-1 rounded bg-emerald-600 px-1.5 py-0.5 text-[11px] font-semibold text-white"
                >
                  <Square className="h-2.5 w-2.5 fill-current" />
                  <span>Stop</span>
                </button>
              ) : hasAnyAlternates ? (
                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onPlayLine(line, 'main')}
                    title="Play 1st / Main chords"
                    className="inline-flex items-center gap-1 rounded bg-stone-100 px-1.5 py-0.5 text-[11px] font-semibold text-stone-700 hover:bg-emerald-50 hover:text-emerald-800"
                  >
                    <Play className="h-2.5 w-2.5 fill-current" />
                    <span>1st</span>
                  </button>
                  <button
                    type="button"
                    data-testid="play-line-alt-btn"
                    onClick={() => onPlayLine(line, 'alt')}
                    title="Play Alt row / [Sub] chords"
                    className="inline-flex items-center gap-1 rounded bg-violet-100/90 px-1.5 py-0.5 text-[11px] font-semibold text-violet-900 hover:bg-violet-200"
                  >
                    <Play className="h-2.5 w-2.5 fill-current" />
                    <span>Alt</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => onPlayLine(line, 'main')}
                  title="Play this line on piano"
                  className="inline-flex items-center gap-1 rounded bg-stone-100 px-1.5 py-0.5 text-[11px] font-semibold text-stone-600 hover:bg-emerald-50 hover:text-emerald-800"
                >
                  <Play className="h-2.5 w-2.5 fill-current" />
                  <span>Play</span>
                </button>
              )}
            </>
          )}
        </div>

        <div className="flex items-center gap-1 opacity-85 transition-opacity group-hover:opacity-100">
          {!showAltLane ? (
            <button
              type="button"
              data-testid="add-alt-row-btn"
              onClick={() =>
                onUpdateLine((prev) => ({
                  ...prev,
                  hasAltLane: true,
                  altLabel: prev.altLabel || 'Alt',
                  altChords: prev.altChords ?? [],
                }))
              }
              title="Add stacked Alt / 2nd-pass chord row above this line (lyrics stay once)"
              className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] font-medium text-violet-700 hover:bg-violet-50"
            >
              <Layers className="h-3 w-3" />
              <span>+ Alt Row</span>
            </button>
          ) : (
            <div className="inline-flex items-center gap-1 rounded bg-violet-50 px-1.5 py-0.5 text-[11px] text-violet-900">
              {altChords.length === 0 && line.chords.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    onUpdateLine((prev) => ({
                      ...prev,
                      hasAltLane: true,
                      altChords: prev.chords.map((c) => ({
                        ...c,
                        id: `ch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                        altSymbol: undefined,
                      })),
                    }))
                  }
                  title="Copy 1st-pass chords into Alt row as starting point"
                  className="inline-flex items-center gap-0.5 font-semibold text-violet-800 hover:underline"
                >
                  <Copy className="h-2.5 w-2.5" />
                  <span>Copy 1st</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (editor?.lane === 'alt') setEditor(null);
                  onUpdateLine((prev) => ({
                    ...prev,
                    hasAltLane: false,
                    altChords: undefined,
                  }));
                }}
                title="Remove Alt chord row"
                className="font-medium text-rose-600 hover:underline"
              >
                Remove Alt Row
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              setLyricsDraft(line.lyrics);
              setIsEditingLyrics((v) => !v);
            }}
            title="Edit line lyrics"
            className="rounded px-1.5 py-0.5 text-[11px] text-stone-500 hover:bg-stone-200/70 hover:text-stone-800"
          >
            <PencilLine className="mr-0.5 inline h-3 w-3" />
            Lyrics
          </button>
          {onInsertLineBelow && (
            <button
              type="button"
              onClick={onInsertLineBelow}
              title="Insert lyric line below"
              className="rounded px-1.5 py-0.5 text-[11px] text-stone-500 hover:bg-stone-200/70 hover:text-stone-800"
            >
              <Plus className="inline h-3 w-3" />
            </button>
          )}
          {onDeleteLine && (
            <button
              type="button"
              onClick={onDeleteLine}
              title="Remove lyric line"
              className="rounded px-1.5 py-0.5 text-[11px] text-stone-400 hover:bg-rose-50 hover:text-rose-600"
            >
              <Trash2 className="inline h-3 w-3" />
            </button>
          )}
        </div>
      </div>

      {/* Inline Lyric String Editor */}
      {isEditingLyrics && (
        <div
          ref={lyricsBoxRef}
          className="mb-2 flex flex-wrap items-center gap-2 rounded-md border border-stone-300 bg-white p-2 print:hidden"
        >
          <input
            type="text"
            value={lyricsDraft}
            onChange={(e) => setLyricsDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') saveLyricsEdit();
              if (e.key === 'Escape') setIsEditingLyrics(false);
            }}
            className="cs-mono min-w-0 flex-1 rounded border border-stone-200 px-2.5 py-1 text-sm text-stone-900 focus:border-indigo-500 focus:outline-none"
            placeholder="Enter lyrics (use hyphens like Fa-ther's for syllable stops)..."
          />
          <button
            type="button"
            onClick={saveLyricsEdit}
            className="inline-flex items-center gap-1 rounded bg-stone-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-stone-800"
          >
            <Check className="h-3.5 w-3.5" /> Save
          </button>
          <button
            type="button"
            onClick={() => setIsEditingLyrics(false)}
            className="rounded px-2 py-1 text-xs text-stone-600 hover:bg-stone-100"
          >
            Cancel
          </button>
        </div>
      )}

      {/* Horizontal scroll-safe track keeping monospace 1ch grid zero-drift on all viewports */}
      <div className="cs-scroll-track relative overflow-x-auto overflow-y-visible pb-0.5 print:overflow-visible">
        <div
          className="cs-mono relative select-none"
          style={{
            width: `${totalCols + labelGutterCh}ch`,
            minWidth: `${totalCols + labelGutterCh}ch`,
          }}
        >
          {/* OPTION 1 TIER: STACKED ALT CHORD LANE (above 1st pass over the same lyrics) */}
          {showAltLane && (
            <div
              data-testid="alt-chord-lane"
              style={{ minHeight: '36px' }}
              className="cs-alt-lane relative mb-0.5 w-full cursor-pointer rounded-t-md border-b border-dashed border-violet-200/90 bg-violet-50/35"
              onClick={(e) => {
                if (e.target !== e.currentTarget) return;
                const rect = e.currentTarget.getBoundingClientRect();
                const rawCol = Math.floor((e.clientX - rect.left) / Math.max(1, charWidthPx));
                const clickedCol = Math.max(0, Math.min(totalCols - 1, rawCol - labelGutterCh));
                openEditorAtChar(clickedCol, 'alt');
              }}
            >
              <span className="pointer-events-none absolute bottom-1.5 left-0 w-[4.5ch] text-[10.5px] font-bold tracking-tight text-violet-700 print:text-stone-600">
                {line.altLabel || 'Alt'}:
              </span>

              {altChords.length === 0 && (
                <span className="pointer-events-none absolute top-2 left-[5.5ch] font-sans text-[11px] text-violet-400 print:hidden">
                  Click above any syllable to add alternate pass chords...
                </span>
              )}

              {positionedAltChords.map((item) => renderPositionedChip(item, 'alt'))}
            </div>
          )}

          {/* TIER 1: MAIN (1st) CHORD LANE */}
          <div
            data-testid="chord-lane"
            style={{ minHeight: hasStackedSubs ? '54px' : '40px' }}
            className={`cs-chord-lane relative w-full cursor-pointer ${
              hasStackedSubs ? 'cs-chord-lane-tall' : ''
            }`}
            onClick={(e) => {
              if (e.target !== e.currentTarget) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const rawCol = Math.floor((e.clientX - rect.left) / Math.max(1, charWidthPx));
              const clickedCol = Math.max(0, Math.min(totalCols - 1, rawCol - labelGutterCh));
              openEditorAtChar(clickedCol, 'main');
            }}
          >
            {showAltLane && (
              <span className="pointer-events-none absolute bottom-1.5 left-0 w-[4.5ch] text-[10.5px] font-bold tracking-tight text-stone-400 print:text-stone-600">
                1st:
              </span>
            )}

            {positionedMainChords.map((item) => renderPositionedChip(item, 'main'))}
          </div>

          {/* TIER 2: MONOSPACE LYRIC CHARACTER GRID */}
          <div
            data-testid="lyric-grid"
            style={{ paddingLeft: labelGutterCh ? `${labelGutterCh}ch` : undefined }}
            className="cs-lyric-row flex items-baseline leading-snug text-stone-900"
          >
            {Array.from({ length: totalCols }).map((_, idx) => {
              const ch = idx < line.lyrics.length ? line.lyrics[idx] : '';
              const isTrailing = idx >= line.lyrics.length;
              const hasMainChord = anchoredMainIndices.has(idx);
              const hasAltChord = anchoredAltIndices.has(idx);
              const isActiveCol = editor?.charIndex === idx;

              return (
                <span
                  key={idx}
                  data-char-index={idx}
                  onClick={() => openEditorAtChar(idx, editor?.lane ?? 'main')}
                  className={`cs-char-cell relative inline-block w-[1ch] cursor-pointer text-center whitespace-pre hover:bg-indigo-100/80 hover:text-indigo-950 ${
                    isActiveCol
                      ? 'rounded-xs bg-indigo-200 font-bold text-indigo-950 print:bg-transparent print:font-normal'
                      : hasMainChord && hasAltChord
                        ? 'border-b-2 border-violet-500/80 print:border-none'
                        : hasMainChord
                          ? 'border-b-2 border-indigo-400/70 print:border-none'
                          : hasAltChord
                            ? 'border-b-2 border-dashed border-violet-400/80 print:border-none'
                            : ''
                  }`}
                >
                  {isTrailing ? (
                    <span className="text-stone-300/80 print:hidden">·</span>
                  ) : (
                    ch
                  )}
                </span>
              );
            })}
          </div>
        </div>
      </div>

      {/* Personal sheet notes: shown right under the line, on screen and in print */}
      {sheetNotes.length > 0 && (
        <div data-testid="sheet-notes" className="mt-1 flex flex-col gap-1 print:mt-0.5">
          {sheetNotes.map(({ chord, lane }) => (
            <button
              key={`${lane}-${chord.id}`}
              type="button"
              onClick={() => openEditorForChord(chord, lane)}
              className="flex items-baseline gap-2 rounded-md border-l-4 border-amber-400 bg-amber-50 px-2.5 py-1 text-left text-[13px] leading-snug text-amber-950 hover:bg-amber-100 print:rounded-none print:border-l-2 print:border-black print:bg-transparent print:px-1.5 print:py-0 print:text-[10.5px] print:text-black"
            >
              <span className="cs-mono shrink-0 text-xs font-bold text-amber-700 print:text-black">
                {chord.symbol}
              </span>
              <span className="font-medium">{chord.sheetNote}</span>
            </button>
          ))}
        </div>
      )}

      {/* Interactive Chord Builder / Spell-Notes Editor Panel */}
      {editor && (() => {
        const editingChordObj = editor.chordId
          ? getChordsForLane(line, editor.lane).find((c) => c.id === editor.chordId)
          : undefined;
        const resolvedSymbol = normalizedPreview || activeInputValue.trim();
        const activeRecordedMidi =
          !editor.editingSub &&
          editingChordObj?.midiVoicing &&
          editingChordObj.midiVoicing.length > 0 &&
          editingChordObj.symbol === resolvedSymbol
            ? editingChordObj.midiVoicing
            : undefined;
        return (
        <div
          ref={editorPanelRef}
          data-testid="chord-pill-editor"
          className={`mt-2 flex flex-col gap-2.5 rounded-xl border-2 p-3 shadow-lg ring-2 print:hidden ${
            editor.lane === 'alt' || editor.editingSub
              ? 'border-violet-400/90 bg-violet-100/85 ring-violet-200/70'
              : 'border-indigo-400/90 bg-indigo-100/85 ring-indigo-200/70'
          }`}
        >
          {/* Top Bar: Lane/Sub Target + Position + Live Chord Input + Play + Nudge + Confirm */}
          <div className="flex flex-wrap items-center gap-2 border-b border-indigo-300/70 pb-2">
            {/* Switch between 1st vs Alt Row if Alt Row is active */}
            {showAltLane && (
              <div className="inline-flex rounded-md border border-stone-200 bg-stone-100 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => openEditorAtChar(editor.charIndex, 'main')}
                  className={`rounded px-2 py-0.5 font-bold ${
                    editor.lane === 'main'
                      ? 'bg-white text-stone-900 shadow-2xs'
                      : 'text-stone-600'
                  }`}
                >
                  1st
                </button>
                <button
                  type="button"
                  onClick={() => openEditorAtChar(editor.charIndex, 'alt')}
                  className={`rounded px-2 py-0.5 font-bold ${
                    editor.lane === 'alt'
                      ? 'bg-violet-600 text-white shadow-2xs'
                      : 'text-violet-700'
                  }`}
                >
                  Alt Row
                </button>
              </div>
            )}

            <span
              className={`rounded px-2 py-1 font-mono text-xs font-semibold ${
                editor.lane === 'alt' || editor.editingSub
                  ? 'bg-violet-50 text-violet-900'
                  : 'bg-indigo-50 text-indigo-800'
              }`}
            >
              col {editor.charIndex}
              {editor.charIndex < line.lyrics.length
                ? ` ("${line.lyrics.slice(editor.charIndex, editor.charIndex + 6).trim() || '␣'}")`
                : ' (trailing)'}
            </span>

            <div className="flex flex-wrap items-center gap-1.5">
              {editor.editingSub && (
                <span className="cs-mono rounded bg-stone-100 px-2 py-1 text-xs font-bold text-stone-700">
                  Base: {editor.draftSymbol || '(pick main first)'}
                </span>
              )}

              <input
                ref={pillInputRef}
                type="text"
                data-testid="chord-pill-input"
                value={activeInputValue}
                onChange={(e) => setActiveInputValue(e.target.value)}
                onKeyDown={handlePillInputKeyDown}
                placeholder={
                  editor.editingSub
                    ? 'Stacked [Sub] chord, e.g. Db9#11'
                    : 'Tap buttons below or type...'
                }
                className={`cs-mono w-40 rounded-md border px-2.5 py-1 text-sm font-bold text-stone-900 focus:ring-2 focus:outline-none sm:w-44 ${
                  editor.editingSub
                    ? 'border-violet-400 bg-white focus:border-violet-600 focus:ring-violet-200'
                    : 'border-indigo-300 bg-white focus:border-indigo-600 focus:ring-indigo-200'
                }`}
              />

              {normalizedPreview && normalizedPreview !== activeInputValue.trim() && (
                <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-mono text-xs font-semibold text-emerald-800">
                  → {normalizedPreview}
                </span>
              )}

              <button
                type="button"
                disabled={!activeInputValue.trim()}
                onClick={() =>
                  activeRecordedMidi
                    ? playMidiVoicing(activeRecordedMidi, 1.35)
                    : playChordSymbolOnce(activeInputValue, 1.3)
                }
                title="Play current chord"
                className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-white px-2 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-40"
              >
                <Volume2 className="h-3.5 w-3.5" />
                <span>Hear</span>
              </button>
            </div>

            {/* Nudge Left / Right */}
            <div className="inline-flex items-center rounded-md border border-stone-200 bg-stone-50">
              <button
                type="button"
                onClick={() => nudgeActiveEditor(-1)}
                title="Nudge left 1 char (Alt + Left)"
                className="px-2 py-1 text-xs font-medium text-stone-700 hover:bg-stone-200/70"
              >
                <ArrowLeft className="inline h-3.5 w-3.5" />
              </button>
              <span className="px-1 text-[11px] text-stone-400 select-none">Nudge</span>
              <button
                type="button"
                onClick={() => nudgeActiveEditor(1)}
                title="Nudge right 1 char (Alt + Right)"
                className="px-2 py-1 text-xs font-medium text-stone-700 hover:bg-stone-200/70"
              >
                <ArrowRight className="inline h-3.5 w-3.5" />
              </button>
            </div>

            {/* Confirm / Next Syllable / Delete / Close */}
            <div className="ml-auto flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => commitEditor(undefined, 1)}
                title="Save chord and jump to next syllable"
                className="inline-flex items-center gap-1 rounded-md bg-indigo-600 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-indigo-700"
              >
                <span>Save &amp; Next ⇥</span>
              </button>
              <button
                type="button"
                onClick={() => commitEditor()}
                title="Save chord and close (or click anywhere outside)"
                className="inline-flex items-center gap-1 rounded-md bg-stone-900 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-stone-800"
              >
                <Check className="h-3.5 w-3.5" />
                <span>Done</span>
              </button>
              {editor.chordId && (
                <button
                  type="button"
                  onClick={() => removeChord(editor.chordId!, editor.lane)}
                  title="Delete chord"
                  className="rounded-md border border-rose-200 bg-rose-50 p-1.5 text-rose-700 hover:bg-rose-100"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setEditor(null)}
                title="Discard unsaved changes (Esc)"
                className="rounded-md p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Live Voicing Note Breakdown + Mini Piano Keyboard */}
          {resolvedSymbol && (
            <ChordVoicingGuide
              symbol={resolvedSymbol}
              recordedMidiVoicing={activeRecordedMidi}
              defaultPreferFlats={getSpellingPreferenceForKey(songKey) === 'flats'}
            />
          )}

          {/* Mode Sub-tabs + Option 2 Stacked [Sub] Toggle + Passing / Hold / Footnote Flags */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-stone-200 bg-stone-100 p-0.5">
                <button
                  type="button"
                  onClick={() =>
                    setEditor({ ...editor, tab: editor.tab === 'builder' ? null : 'builder' })
                  }
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold ${
                    editor.tab === 'builder'
                      ? 'bg-white text-stone-900 shadow-2xs'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  <SlidersHorizontal className="h-3 w-3" />
                  <span>Chord Builder</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setEditor({ ...editor, tab: editor.tab === 'lookup' ? null : 'lookup' })
                  }
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold ${
                    editor.tab === 'lookup'
                      ? 'bg-white text-stone-900 shadow-2xs'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  <Search className="h-3 w-3" />
                  <span>Spell Notes (Bass Up)</span>
                </button>
                <button
                  type="button"
                  data-testid="midi-input-tab"
                  onClick={() =>
                    setEditor({ ...editor, tab: editor.tab === 'midi' ? null : 'midi' })
                  }
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold ${
                    editor.tab === 'midi'
                      ? 'bg-white text-stone-900 shadow-2xs'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  <Piano className="h-3 w-3" />
                  <span>MIDI Input</span>
                </button>
              </div>

              {/* OPTION 2: Per-Chord Stacked [Sub] Toggle (on 1st-pass chords) */}
              {editor.lane === 'main' && (
                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    data-testid="toggle-stacked-sub-btn"
                    disabled={!editor.draftSymbol.trim() && !editor.editingSub}
                    onClick={() =>
                      setEditor({
                        ...editor,
                        editingSub: !editor.editingSub,
                        tab: !editor.editingSub && !editor.tab ? 'builder' : editor.tab,
                      })
                    }
                    title="Attach or edit a Real-Book style [Sub] chord stacked directly above this chord"
                    className={`rounded-md border px-2.5 py-1 text-xs font-bold transition-colors disabled:opacity-40 ${
                      editor.editingSub
                        ? 'border-violet-600 bg-violet-600 text-white shadow-2xs'
                        : editor.draftAltSymbol
                          ? 'border-violet-300 bg-violet-50 text-violet-900 hover:bg-violet-100'
                          : 'border-stone-200 bg-white text-violet-700 hover:bg-violet-50'
                    }`}
                  >
                    {editor.editingSub
                      ? `Editing [Sub]${editor.draftAltSymbol ? `: ${editor.draftAltSymbol}` : ''} (Back to Main)`
                      : editor.draftAltSymbol
                        ? `Stacked [${editor.draftAltSymbol}]`
                        : '+ Stacked [Sub]'}
                  </button>

                  {editor.draftAltSymbol && (
                    <button
                      type="button"
                      onClick={() =>
                        setEditor({ ...editor, draftAltSymbol: '', editingSub: false })
                      }
                      className="text-[11px] font-medium text-rose-600 hover:underline"
                    >
                      Clear [Sub]
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setEditor({ ...editor, isPassing: !editor.isPassing })}
                className={`rounded-md border px-2 py-1 text-xs font-medium ${
                  editor.isPassing
                    ? 'border-indigo-600 bg-indigo-600 text-white'
                    : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-100'
                }`}
              >
                (passing)
              </button>

              <button
                type="button"
                onClick={() => setEditor({ ...editor, isHold: !editor.isHold })}
                className={`rounded-md border px-2 py-1 text-xs font-medium ${
                  editor.isHold
                    ? 'border-amber-600 bg-amber-600 text-white'
                    : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-100'
                }`}
              >
                (hold)
              </button>

              <button
                type="button"
                onClick={() => {
                  const nextShow = !editor.showFootnoteEditor;
                  const defaultMarker = editor.footnoteRef || '*';
                  const existingText =
                    footnotes.find((f) => f.marker === defaultMarker)?.text ?? '';
                  setEditor({
                    ...editor,
                    showFootnoteEditor: nextShow,
                    footnoteRef: nextShow ? defaultMarker : editor.footnoteRef,
                    footnoteTextDraft: nextShow
                      ? editor.footnoteTextDraft || existingText
                      : editor.footnoteTextDraft,
                  });
                }}
                className={`rounded-md border px-2 py-1 text-xs font-medium ${
                  editor.footnoteRef
                    ? 'border-indigo-300 bg-indigo-50 text-indigo-900'
                    : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-100'
                }`}
              >
                Footnote {editor.footnoteRef ? `(${editor.footnoteRef})` : '*'}
              </button>

              <button
                type="button"
                data-testid="sheet-note-btn"
                onClick={() => setEditor({ ...editor, showSheetNote: !editor.showSheetNote })}
                title="Personal note shown right on the sheet under this line"
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium ${
                  editor.sheetNoteDraft.trim()
                    ? 'border-amber-400 bg-amber-100 text-amber-900'
                    : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-100'
                }`}
              >
                <StickyNote className="h-3 w-3" />
                <span>Sheet Note</span>
              </button>
            </div>
          </div>

          {/* Active Sub-View: Chord Builder, Spell-Notes lookup, or MIDI keyboard lookup */}
          {editor.tab === 'builder' ? (
            <ChordBuilderPad
              value={activeInputValue}
              preferSharps={preferSharps}
              onChange={(nextSym) => setActiveInputValue(nextSym)}
            />
          ) : editor.tab === 'lookup' || editor.tab === 'midi' ? (
            <div className="rounded-lg border border-stone-200 bg-stone-50/50 p-2.5">
              <ChordLookupPanel
                key={editor.tab}
                source={editor.tab === 'midi' ? 'midi' : 'spell'}
                songKey={songKey}
                selectButtonLabel={editor.editingSub ? 'Set as [Sub]' : 'Place Here'}
                onSelectChord={(sym) => {
                  if (editor.editingSub) {
                    setEditor({ ...editor, draftAltSymbol: sym, editingSub: false });
                  } else {
                    commitEditor(sym);
                  }
                }}
              />
            </div>
          ) : null}

          {/* Personal Sheet Note (shows under the line on the sheet) */}
          {editor.showSheetNote && (
            <div className="flex items-center gap-2 border-t border-stone-100 pt-2">
              <StickyNote className="h-3.5 w-3.5 shrink-0 text-amber-600" />
              <input
                type="text"
                data-testid="sheet-note-input"
                value={editor.sheetNoteDraft}
                autoFocus={!editor.sheetNoteDraft}
                onChange={(e) => setEditor({ ...editor, sheetNoteDraft: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitEditor();
                  }
                }}
                placeholder="Note to see while playing, e.g. 'lay back here, rubato into the bridge'"
                className="min-w-0 flex-1 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-sm text-stone-900 focus:border-amber-500 focus:outline-none"
              />
              {editor.sheetNoteDraft && (
                <button
                  type="button"
                  onClick={() => setEditor({ ...editor, sheetNoteDraft: '' })}
                  className="text-[11px] font-medium text-rose-600 hover:underline"
                >
                  Clear
                </button>
              )}
            </div>
          )}

          {/* Optional Footnote Picker */}
          {editor.showFootnoteEditor && (
            <div className="flex flex-wrap items-center gap-2 border-t border-stone-100 pt-2">
              <span className="text-xs font-medium text-stone-600">Marker:</span>
              <div className="flex items-center gap-1">
                {FOOTNOTE_MARKERS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      const existing = footnotes.find((f) => f.marker === m)?.text ?? '';
                      setEditor({
                        ...editor,
                        footnoteRef: m,
                        footnoteTextDraft: existing || editor.footnoteTextDraft,
                      });
                    }}
                    className={`rounded px-1.5 py-0.5 font-mono text-xs font-bold ${
                      editor.footnoteRef === m
                        ? 'bg-indigo-600 text-white'
                        : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
                    }`}
                  >
                    {m}
                  </button>
                ))}
                {editor.footnoteRef && (
                  <button
                    type="button"
                    onClick={() =>
                      setEditor({ ...editor, footnoteRef: '', showFootnoteEditor: false })
                    }
                    className="ml-1 text-[11px] text-rose-600 hover:underline"
                  >
                    Detach
                  </button>
                )}
              </div>

              <input
                type="text"
                value={editor.footnoteTextDraft}
                onChange={(e) => setEditor({ ...editor, footnoteTextDraft: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitEditor();
                  }
                }}
                placeholder="e.g. D/F# = F# bass, RH: D-B-Bb-D -> G7"
                className="cs-mono min-w-[220px] flex-1 rounded border border-stone-300 bg-white px-2 py-1 text-xs text-stone-900 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          )}
        </div>
        );
      })()}
    </div>
  );
}
