'use client';

import React, { useState } from 'react';
import { FileCode2, FileJson, Library, Music2, Upload, X } from 'lucide-react';
import {
  importFromChordPro,
  seedSongFromPlainLyrics,
  validateAndImportSongJson,
} from '@/lib/chordpro';
import { COMMON_KEYS } from '@/lib/music';
import { copySampleSheet, SAMPLE_SHEETS } from '@/lib/sample-sheets';
import { Song } from '@/types/chordsketch';

interface SeedImportModalProps {
  open: boolean;
  onClose: () => void;
  onImportSong: (song: Song, sourceLabel: string) => void;
}

type ModalTab = 'lyrics' | 'chordpro' | 'json' | 'samples';

const SAMPLE_PLAIN_SEED = `[Verse 1]
Be Thou my Vi-sion, O Lord of my heart;
Naught be all else to me, save that Thou art.

[Refrain]
Thou my best thought, by day or by night,
Wak-ing or sleep-ing, Thy pres-ence my light.`;

const SAMPLE_CHORDPRO_SEED = `{title: Amazing Grace}
{subtitle: (NEW BRITAIN)}
{key: F Major}
{time: 3/4}

{comment: PASS 1 - F MAJOR}
{start_of_verse: VERSE 1}
A-[F]maz-ing [F7/A]grace! How [Bb]sweet the [F/A]sound
That [Dm7]saved a [G9]wretch like [C9sus4]me! [/Bb(passing)]
I [F]once was [F/A]lost, but [Bb]now am [Bdim7]found;
Was [F/C]blind, but [C13b9]now I [F6/9(hold)]see.
{end_of_verse}
{comment: footnote * = Bdim7 = LH B-Ab, RH D-F-G resolving inward to F/C}`;

export function SeedImportModal({ open, onClose, onImportSong }: SeedImportModalProps) {
  const [tab, setTab] = useState<ModalTab>('lyrics');
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [songKey, setSongKey] = useState('Eb Major');
  const [timeSignature, setTimeSignature] = useState('4/4');
  const [plainText, setPlainText] = useState(SAMPLE_PLAIN_SEED);
  const [chordProText, setChordProText] = useState(SAMPLE_CHORDPRO_SEED);
  const [jsonText, setJsonText] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    try {
      const content = await file.text();
      if (file.name.endsWith('.json')) {
        setTab('json');
        setJsonText(content);
      } else {
        setTab('chordpro');
        setChordProText(content);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to read file.');
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      if (tab === 'lyrics') {
        if (!plainText.trim()) {
          setError('Paste at least one line of lyrics.');
          return;
        }
        const created = seedSongFromPlainLyrics({
          title: title.trim() || 'New Hymn / Lead Sheet',
          subtitle,
          key: songKey,
          timeSignature,
          rawText: plainText,
        });
        onImportSong(created, 'Seeded from plain lyrics');
        onClose();
      } else if (tab === 'chordpro') {
        if (!chordProText.trim()) {
          setError('Paste or upload a ChordPro sheet.');
          return;
        }
        const created = importFromChordPro(chordProText);
        onImportSong(created, 'Imported ChordPro sheet');
        onClose();
      } else {
        if (!jsonText.trim()) {
          setError('Paste or upload a ChordSketch JSON backup.');
          return;
        }
        const created = validateAndImportSongJson(jsonText);
        onImportSong(created, 'Imported JSON backup');
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not parse input.');
    }
  };

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/50 p-4 backdrop-blur-xs print:hidden"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-stone-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-stone-200 px-5 py-3.5">
          <div>
            <h2 className="text-base font-bold text-stone-900">Seed Song or Import Sheet</h2>
            <p className="text-xs text-stone-500">
              Paste plain lyrics (split into sections automatically), ChordPro, or a JSON backup, or load a sample.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mode Tabs + File Upload */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 bg-stone-50 px-5 py-2.5">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setTab('lyrics');
                setError(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold ${
                tab === 'lyrics'
                  ? 'bg-stone-900 text-white'
                  : 'text-stone-600 hover:bg-stone-200/70'
              }`}
            >
              <Music2 className="h-3.5 w-3.5" />
              Plain Lyrics
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('chordpro');
                setError(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold ${
                tab === 'chordpro'
                  ? 'bg-stone-900 text-white'
                  : 'text-stone-600 hover:bg-stone-200/70'
              }`}
            >
              <FileCode2 className="h-3.5 w-3.5" />
              ChordPro
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('json');
                setError(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold ${
                tab === 'json'
                  ? 'bg-stone-900 text-white'
                  : 'text-stone-600 hover:bg-stone-200/70'
              }`}
            >
              <FileJson className="h-3.5 w-3.5" />
              JSON Backup
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('samples');
                setError(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold ${
                tab === 'samples'
                  ? 'bg-stone-900 text-white'
                  : 'text-stone-600 hover:bg-stone-200/70'
              }`}
            >
              <Library className="h-3.5 w-3.5" />
              Samples
            </button>
          </div>

          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-stone-300 bg-white px-2.5 py-1 text-xs font-medium text-stone-700 hover:bg-stone-100">
            <Upload className="h-3.5 w-3.5" />
            <span>Load File (.cho / .json)</span>
            <input
              type="file"
              accept=".cho,.crd,.pro,.chopro,.txt,.json"
              onChange={handleFileUpload}
              className="hidden"
            />
          </label>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5">
          {tab === 'lyrics' && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">Title</label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Be Thou My Vision"
                    className="w-full rounded-md border border-stone-300 px-3 py-1.5 text-sm text-stone-900 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">
                    Subtitle / Tune Name
                  </label>
                  <input
                    type="text"
                    value={subtitle}
                    onChange={(e) => setSubtitle(e.target.value)}
                    placeholder="(SLANE)"
                    className="w-full rounded-md border border-stone-300 px-3 py-1.5 text-sm text-stone-900 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">Key</label>
                  <select
                    value={songKey}
                    onChange={(e) => setSongKey(e.target.value)}
                    className="w-full rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm text-stone-900 focus:border-indigo-500 focus:outline-none"
                  >
                    {COMMON_KEYS.map((k) => (
                      <option key={k} value={k}>
                        {k}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-700">
                    Time Signature &amp; Feel
                  </label>
                  <input
                    type="text"
                    value={timeSignature}
                    onChange={(e) => setTimeSignature(e.target.value)}
                    placeholder="3/4 or 4/4 (pickup on beat 4)"
                    className="w-full rounded-md border border-stone-300 px-3 py-1.5 text-sm text-stone-900 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-700">
                  Lyrics (use `[Verse]`, `[Refrain]`, `[Pass 2]` or blank lines to split sections; hyphens like `Vi-sion` mark syllable stops)
                </label>
                <textarea
                  rows={8}
                  value={plainText}
                  onChange={(e) => setPlainText(e.target.value)}
                  className="cs-mono w-full rounded-md border border-stone-300 p-3 text-sm text-stone-900 focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>
          )}

          {tab === 'chordpro' && (
            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-700">
                ChordPro Sheet (`[Chord]` inline over syllables, `{`{title:...}`}`, `{`{key:...}`}`)
              </label>
              <textarea
                rows={12}
                value={chordProText}
                onChange={(e) => setChordProText(e.target.value)}
                className="cs-mono w-full rounded-md border border-stone-300 p-3 text-sm text-stone-900 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          )}

          {tab === 'json' && (
            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-700">
                ChordSketch JSON Backup
              </label>
              <textarea
                rows={12}
                value={jsonText}
                onChange={(e) => setJsonText(e.target.value)}
                placeholder='{"title": "...", "passes": [...]}'
                className="cs-mono w-full rounded-md border border-stone-300 p-3 text-sm text-stone-900 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          )}

          {tab === 'samples' && (
            <ul className="space-y-2">
              {SAMPLE_SHEETS.map((sample) => (
                <li
                  key={sample.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-stone-200 p-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-stone-900">{sample.title}</p>
                    <p className="text-xs text-stone-500">{sample.subtitle}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onImportSong(copySampleSheet(sample), 'Loaded sample');
                      onClose();
                    }}
                    className="shrink-0 rounded-md border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-800 hover:bg-stone-100"
                  >
                    Load
                  </button>
                </li>
              ))}
            </ul>
          )}

          {error && (
            <div className="mt-3 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
              {error}
            </div>
          )}

          <div className="mt-5 flex items-center justify-end gap-2 border-t border-stone-100 pt-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md px-3.5 py-1.5 text-xs font-medium text-stone-600 hover:bg-stone-100"
            >
              Cancel
            </button>
            {tab !== 'samples' && (
              <button
                type="submit"
                className="rounded-md bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700"
              >
                Create Sheet
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
