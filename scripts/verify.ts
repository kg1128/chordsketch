import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import {
  getSyllableStops,
  nextSyllableIndex,
  normalizeChordSymbol,
  parseChordInput,
  semitonesBetweenKeys,
  transposeChordSymbol,
  transposeSong,
} from '../src/lib/music';
import { computeChordLayout } from '../src/lib/collision';
import {
  exportSongToChordPro,
  importFromChordPro,
  seedSongFromPlainLyrics,
  validateAndImportSongJson,
} from '../src/lib/chordpro';
import { createStarterSong } from '../src/lib/sample-song';
import {
  computeFreePlayKeyRange,
  identifyChordsFromMidiNotes,
  identifyChordsFromNotes,
  parseBottomUpNoteSequence,
  voiceChordSymbolToMidi,
} from '../src/lib/chord-voicer-and-lookup';
import { assembleChordFromParts, decomposeChordSymbol } from '../src/components/ChordBuilderPad';
import { buildPlaybackEventsForLines, collectLinesFromSong } from '../src/lib/audio-engine';
import os from 'node:os';
import { GET as getSheets, PUT as putSheets } from '../src/app/api/sheets/route';
import {
  GET as getSnapshots,
  POST as postSnapshot,
} from '../src/app/api/sheets/snapshots/route';

async function main() {
  console.log('1. Verifying Smart Music Parser...');
  assert.equal(normalizeChordSymbol('bb'), 'Bb');
  assert.equal(normalizeChordSymbol('b'), 'B');
  assert.equal(normalizeChordSymbol('abM9'), 'Abmaj9');
  assert.equal(normalizeChordSymbol('d-7b5'), 'Dm7b5');
  assert.equal(normalizeChordSymbol('ebm(M7)'), 'Ebm(maj7)');
  assert.equal(normalizeChordSymbol('d/f#'), 'D/F#');
  assert.equal(normalizeChordSymbol('/eb'), '/Eb');
  assert.equal(normalizeChordSymbol('eb6/9'), 'Eb6/9');
  assert.equal(normalizeChordSymbol('c6/9/g'), 'C6/9/G');
  assert.equal(normalizeChordSymbol('bb9sus'), 'Bb9sus4');
  assert.equal(normalizeChordSymbol('f#o7'), 'F#dim7');

  const inlineParsed = parseChordInput('bb/d (passing)');
  assert.equal(inlineParsed.symbol, 'Bb/D');
  assert.equal(inlineParsed.isPassing, true);

  const holdParsed = parseChordInput('eb6/9 (hold)');
  assert.equal(holdParsed.symbol, 'Eb6/9');
  assert.equal(holdParsed.isHold, true);

  console.log('2. Verifying Pitch-Class Transposer & Enharmonic Spelling...');
  const ebToC = semitonesBetweenKeys('Eb Major', 'C Major');
  assert.equal(ebToC, -3);
  assert.equal(transposeChordSymbol('Eb', -3, 'jazz-c'), 'C');
  assert.equal(transposeChordSymbol('Abmaj9', -3, 'jazz-c'), 'Fmaj9');
  assert.equal(transposeChordSymbol('Dm7b5', -3, 'jazz-c'), 'Bm7b5');
  assert.equal(transposeChordSymbol('Ebm(maj7)', -3, 'jazz-c'), 'Cm(maj7)');
  assert.equal(transposeChordSymbol('/Eb', -3, 'jazz-c'), '/C');
  assert.equal(transposeChordSymbol('Eb6/9', -3, 'jazz-c'), 'C6/9');
  assert.equal(transposeChordSymbol('D/F#', -3, 'jazz-c'), 'B/D#');

  const starter = createStarterSong();
  const inC = transposeSong(starter, -3, 'C Major');
  assert.equal(inC.key, 'C Major');
  const roundTripEb = transposeSong(inC, 3, 'Eb Major');
  assert.equal(roundTripEb.key, 'Eb Major');
  assert.equal(roundTripEb.passes[0].sections[0].lines[0].chords[0].symbol, 'Eb');
  assert.equal(roundTripEb.passes[0].sections[0].lines[0].chords[3].symbol, 'Abmaj9');

  console.log('3. Verifying Tap Chord Builder Decompose & Assemble...');
  const builderCases = [
    'Eb',
    'Ebm(maj7)',
    'Dm7b5',
    'Bb9sus4',
    'Abmaj9#11',
    'D/F#',
    '/Eb',
    'Eb6/9',
    'G7#5',
    'F#dim7',
  ];
  for (const sym of builderCases) {
    const parts = decomposeChordSymbol(sym);
    const rebuilt = assembleChordFromParts(parts);
    assert.equal(rebuilt, sym, `Builder round-trip failed for ${sym} -> ${rebuilt}`);
  }

  console.log('4. Verifying Bottom-Up Chord Lookup Tool (Bass Note Upward)...');
  const spelled = parseBottomUpNoteSequence('F# D A C');
  assert.equal(spelled.length, 4);
  assert.ok(
    spelled[0].midi < spelled[1].midi &&
      spelled[1].midi < spelled[2].midi &&
      spelled[2].midi < spelled[3].midi
  );

  assert.equal(identifyChordsFromNotes('F# D A C', 'sharps').matches[0]?.symbol, 'D7/F#');
  assert.equal(identifyChordsFromNotes('Eb G Db F Bb', 'flats').matches[0]?.symbol, 'Eb9');
  assert.equal(identifyChordsFromNotes('D F Ab C', 'flats').matches[0]?.symbol, 'Dm7b5');
  assert.equal(identifyChordsFromNotes('Eb Gb Bb D', 'flats').matches[0]?.symbol, 'Ebm(maj7)');
  assert.equal(identifyChordsFromNotes('G F B Eb', 'flats').matches[0]?.symbol, 'G7#5');
  assert.ok(
    identifyChordsFromNotes('Eb E G# B D# F#', 'flats').matches.some(
      (m) => m.symbol === 'Emaj9/Eb'
    )
  );
  assert.equal(identifyChordsFromNotes('E A D G B', 'jazz-c').matches[0]?.symbol, 'Em11');

  console.log('5. Verifying Solo Piano MIDI Voicer & Playback Event Scheduler...');
  for (const sym of ['Eb', 'Bb/D', 'Abmaj9', 'Ebm(maj7)', 'D/F#', '/D', 'Emaj9/Eb']) {
    const voicing = voiceChordSymbolToMidi(sym);
    assert.ok(voicing.length >= 2);
    assert.ok(voicing[0] >= 36 && voicing[0] <= 55);
  }
  const events = buildPlaybackEventsForLines(collectLinesFromSong(starter), 76);
  assert.ok(events.length >= 20);

  console.log('6. Verifying Option 1 (Alt Row) & Option 2 (Per-Chord Stacked [Sub])...');
  const altTestSong = createStarterSong();
  // Option 2: Attach stacked [Db9#11] sub onto Line 4 C7b9
  const line4 = altTestSong.passes[0].sections[1].lines[1];
  const c7Idx = line4.chords.findIndex((c) => c.symbol === 'C7b9');
  line4.chords[c7Idx] = { ...line4.chords[c7Idx], altSymbol: 'Db9#11' };

  // Option 1: Attach stacked Alt Row onto Line 3
  const line3 = altTestSong.passes[0].sections[1].lines[0];
  line3.hasAltLane = true;
  line3.altLabel = '2nd';
  line3.altChords = [
    { id: 'alt-1', symbol: 'Emaj9/Eb', charIndex: 0 },
    { id: 'alt-2', symbol: 'Abmaj7#11/Eb', charIndex: 11 },
  ];

  // Verify transposition transposes BOTH altSymbol and altChords!
  const transposedAltSong = transposeSong(altTestSong, -3, 'C Major');
  const tLine4 = transposedAltSong.passes[0].sections[1].lines[1];
  assert.equal(tLine4.chords[c7Idx].symbol, 'A7b9');
  assert.equal(tLine4.chords[c7Idx].altSymbol, 'Bb9#11');

  const tLine3 = transposedAltSong.passes[0].sections[1].lines[0];
  assert.equal(tLine3.altChords?.[0].symbol, 'Dbmaj9/C');

  // Verify Playback events switch cleanly between 'main' and 'alt'
  const line3MainEvents = buildPlaybackEventsForLines([line3], 76, 'main');
  const line3AltEvents = buildPlaybackEventsForLines([line3], 76, 'alt');
  assert.equal(line3MainEvents[0].symbol, 'Bbm9');
  assert.equal(line3AltEvents[0].symbol, 'Emaj9/Eb');

  const line4MainEvents = buildPlaybackEventsForLines([line4], 76, 'main');
  const line4AltEvents = buildPlaybackEventsForLines([line4], 76, 'alt');
  assert.ok(line4MainEvents.some((e) => e.symbol === 'C7b9'));
  assert.ok(line4AltEvents.some((e) => e.symbol === 'Db9#11'));

  // Verify ChordPro + JSON round-trip preserves BOTH Option 1 and Option 2!
  const choWithAlts = exportSongToChordPro(altTestSong);
  assert.ok(choWithAlts.includes('[C7b9|Db9#11]'));
  assert.ok(choWithAlts.includes('{alt_line: [2nd] ::'));
  const reimpAlts = importFromChordPro(choWithAlts);
  assert.equal(reimpAlts.passes[0].sections[1].lines[1].chords[c7Idx].altSymbol, 'Db9#11');
  assert.equal(reimpAlts.passes[0].sections[1].lines[0].altChords?.[0].symbol, 'Emaj9/Eb');
  assert.equal(reimpAlts.passes[0].sections[1].lines[0].altLabel, '2nd');

  const jsonWithAlts = validateAndImportSongJson(JSON.stringify(altTestSong));
  assert.equal(jsonWithAlts.passes[0].sections[1].lines[1].chords[c7Idx].altSymbol, 'Db9#11');
  assert.equal(jsonWithAlts.passes[0].sections[1].lines[0].altChords?.length, 2);

  console.log('6b. Verifying Collision Layout & ChordPro/JSON Round-Trip...');
  const sampleLyrics = "This is my Fa-ther's world,";
  assert.deepEqual(getSyllableStops(sampleLyrics), [0, 5, 8, 11, 14, 21]);
  assert.equal(nextSyllableIndex(sampleLyrics, 11, 1), 14);

  const crowdedLayout = computeChordLayout([
    { id: '1', symbol: 'Ebm(maj7)', charIndex: 10 },
    { id: '2', symbol: 'Ebm6', charIndex: 13 },
  ]);
  assert.equal(crowdedLayout[1].isDisplaced, true);
  assert.equal(crowdedLayout[1].showLeaderTick, true);

  const exportedCho = exportSongToChordPro(starter);
  const reimported = importFromChordPro(exportedCho);
  assert.equal(reimported.passes.length, 2);
  assert.equal(reimported.footnotes.length, 3);
  assert.equal(validateAndImportSongJson(JSON.stringify(starter)).passes.length, 2);
  assert.equal(
    seedSongFromPlainLyrics({
      title: 'Test',
      key: 'F Major',
      timeSignature: '3/4',
      rawText: '[Verse 1]\nLine one\n\n[Refrain]\nLine two',
    }).passes[0].sections.length,
    2
  );

  console.log('7. Verifying Disk Auto-Save API (/api/sheets & /api/sheets/snapshots)...');
  const tmpTestDir = path.join(os.tmpdir(), `chordsketch-verify-${Date.now()}`);
  process.env.CHORDSKETCH_SHEETS_DIR = tmpTestDir;
  try {
    const putReq = new NextRequest('http://localhost:3088/api/sheets', {
      method: 'PUT',
      body: JSON.stringify({ songs: [starter], activeSongId: starter.id }),
    });
    const putRes = await putSheets(putReq);
    assert.equal(putRes.status, 200);
    const putBody = await putRes.json();
    assert.equal(putBody.ok, true);

    const getRes = await getSheets();
    const getBody = await getRes.json();
    assert.equal(getBody.initialized, true);
    assert.equal(getBody.songs.length, 1);
    assert.equal(getBody.songs[0].title, starter.title);

    // Check both .json and .cho exist in working folder
    const writtenFiles = await fs.readdir(tmpTestDir);
    assert.ok(writtenFiles.some((f) => f.endsWith('.json') && f !== '_state.json'));
    assert.ok(writtenFiles.some((f) => f.endsWith('.cho')));

    const snapReq = new NextRequest('http://localhost:3088/api/sheets/snapshots', {
      method: 'POST',
      body: JSON.stringify({ song: starter, reason: 'Verify test checkpoint' }),
    });
    const snapRes = await postSnapshot(snapReq);
    assert.equal(snapRes.status, 200);

    // Verify archive subfolder created
    const archiveEntries = await fs.readdir(path.join(tmpTestDir, 'archive'));
    assert.equal(archiveEntries.length, 1);

    const snapGetReq = new NextRequest(
      `http://localhost:3088/api/sheets/snapshots?songId=${starter.id}`
    );
    const snapGetRes = await getSnapshots(snapGetReq);
    const snapGetBody = await snapGetRes.json();
    assert.equal(snapGetBody.snapshots.length, 1);
  } finally {
    delete process.env.CHORDSKETCH_SHEETS_DIR;
    await fs.rm(tmpTestDir, { recursive: true, force: true }).catch(() => {});
  }

  console.log('4b. Verifying Free Play MIDI Chord Identification & Key Range...');
  const midiF = identifyChordsFromMidiNotes([41, 57, 60], 'flats');
  assert.equal(midiF.notes.length, 3);
  assert.equal(midiF.matches[0]?.symbol, 'F');

  const midiD7Fsharp = identifyChordsFromMidiNotes([42, 50, 57, 60], 'sharps');
  assert.equal(midiD7Fsharp.matches[0]?.symbol, 'D7/F#');

  const midiCm7b5Bb = identifyChordsFromMidiNotes([46, 54, 58, 60, 63], 'flats');
  assert.ok(
    midiCm7b5Bb.matches.some((m) => m.symbol === 'Cm7b5/Bb' || m.symbol === 'Ebm6/Bb'),
    `Expected Cm7b5/Bb or Ebm6/Bb, got ${midiCm7b5Bb.matches.map((m) => m.symbol).join(', ')}`
  );

  const midiSingle = identifyChordsFromMidiNotes([60], 'flats');
  assert.equal(midiSingle.notes.length, 1);
  assert.equal(midiSingle.noteText, 'C4');
  assert.equal(midiSingle.matches.length, 0);

  assert.deepEqual(computeFreePlayKeyRange([]), { startMidi: 36, endMidi: 96 });
  assert.deepEqual(computeFreePlayKeyRange([28, 100]), { startMidi: 24, endMidi: 107 });

  console.log('ALL CHORDSKETCH v3 VERIFICATION CHECKS PASSED!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
