import { Song } from '@/types/chordsketch';

export function createStarterSong(): Song {
  return {
    id: 'starter-terra-beata',
    title: "This Is My Father's World",
    subtitle: '(TERRA BEATA)',
    key: 'Eb Major',
    timeSignature: '4/4 (pickup on beat 4)',
    updatedAt: '2026-11-25T16:00:00.000Z',
    passes: [
      {
        id: 'pass-1-eb',
        label: 'PASS 1 - Eb MAJOR (SOLO STATEMENT)',
        keyOverride: 'Eb Major',
        sections: [
          {
            id: 'sec-p1-verse',
            label: 'VERSE 1',
            lines: [
              {
                id: 'line-p1-1',
                lineNumber: 'Line 1',
                lyrics: "This is my Fa-ther's world, And to my lis-tening ears,",
                chords: [
                  { id: 'c-101', symbol: 'Eb', charIndex: 0 },
                  { id: 'c-102', symbol: 'Bb/D', charIndex: 8, isPassing: true },
                  { id: 'c-103', symbol: 'Cm7', charIndex: 11 },
                  { id: 'c-104', symbol: 'Abmaj9', charIndex: 21 },
                  { id: 'c-105', symbol: 'Eb/G', charIndex: 32 },
                  { id: 'c-106', symbol: 'Fm7', charIndex: 38 },
                  { id: 'c-107', symbol: 'Bb9sus4', charIndex: 49 },
                  { id: 'c-108', symbol: '/D', charIndex: 56, isPassing: true },
                ],
              },
              {
                id: 'line-p1-2',
                lineNumber: 'Line 2',
                lyrics: 'All na-ture sings, and round me rings The mu-sic of the spheres.',
                chords: [
                  { id: 'c-109', symbol: 'Eb', charIndex: 4 },
                  { id: 'c-110', symbol: 'G7#5', charIndex: 12, footnoteRef: '*' },
                  { id: 'c-111', symbol: 'Cm9', charIndex: 23 },
                  { id: 'c-112', symbol: 'F13', charIndex: 32 },
                  { id: 'c-113', symbol: 'Fm9', charIndex: 42 },
                  { id: 'c-114', symbol: 'Bb13b9', charIndex: 49 },
                  { id: 'c-115', symbol: 'Eb6/9', charIndex: 56, isHold: true },
                ],
              },
            ],
          },
          {
            id: 'sec-p1-refrain',
            label: 'REFRAIN',
            lines: [
              {
                id: 'line-p1-3',
                lineNumber: 'Line 3',
                lyrics: "This is my Fa-ther's world: I rest me in the thought",
                chords: [
                  { id: 'c-116', symbol: 'Bbm9', charIndex: 0 },
                  { id: 'c-117', symbol: 'Eb9', charIndex: 8, isPassing: true },
                  { id: 'c-118', symbol: 'Abmaj9', charIndex: 11 },
                  { id: 'c-119', symbol: 'Ebm(maj7)', charIndex: 21, footnoteRef: '**' },
                  { id: 'c-120', symbol: 'Ebm6', charIndex: 30 },
                  { id: 'c-121', symbol: 'Eb/G', charIndex: 38 },
                  { id: 'c-122', symbol: 'Cm7', charIndex: 45 },
                  { id: 'c-123', symbol: '/Bb', charIndex: 54, isPassing: true },
                ],
              },
              {
                id: 'line-p1-4',
                lineNumber: 'Line 4',
                lyrics: 'Of rocks and trees, of skies and seas; His hand the won-ders wrought.',
                chords: [
                  { id: 'c-124', symbol: 'Am7b5', charIndex: 3 },
                  { id: 'c-125', symbol: 'Abm6', charIndex: 13 },
                  { id: 'c-126', symbol: 'Eb/G', charIndex: 23 },
                  { id: 'c-127', symbol: 'C7b9', charIndex: 33 },
                  { id: 'c-128', symbol: 'Fm9', charIndex: 43 },
                  { id: 'c-129', symbol: 'Bb13', charIndex: 52 },
                  { id: 'c-130', symbol: 'Eb', charIndex: 61 },
                ],
              },
            ],
          },
        ],
      },
      {
        id: 'pass-2-reharm',
        label: 'PASS 2 - VAR 2 (PEDAL & INNER VOICE REHARM)',
        keyOverride: 'Eb Major',
        sections: [
          {
            id: 'sec-p2-refrain',
            label: 'REFRAIN (REHARM)',
            lines: [
              {
                id: 'line-p2-1',
                lineNumber: 'Line 3b',
                lyrics: "This is my Fa-ther's world: I rest me in the thought",
                chords: [
                  { id: 'c-201', symbol: 'Emaj9/Eb', charIndex: 0 },
                  { id: 'c-202', symbol: 'Abmaj7#11/Eb', charIndex: 11 },
                  { id: 'c-203', symbol: 'Dm7b5', charIndex: 28 },
                  { id: 'c-204', symbol: 'G7alt', charIndex: 35, isPassing: true },
                  { id: 'c-205', symbol: 'Cm9', charIndex: 45 },
                  { id: 'c-206', symbol: 'F9sus4', charIndex: 54, isPassing: true },
                ],
              },
              {
                id: 'line-p2-2',
                lineNumber: 'Line 4b',
                lyrics: 'Of rocks and trees, of skies and seas; His hand the won-ders wrought.',
                chords: [
                  { id: 'c-207', symbol: 'Bbmaj9', charIndex: 3 },
                  { id: 'c-208', symbol: 'D/F#', charIndex: 13, footnoteRef: '***' },
                  { id: 'c-209', symbol: 'Gm9', charIndex: 23 },
                  { id: 'c-210', symbol: 'Db9#11', charIndex: 33 },
                  { id: 'c-211', symbol: 'Cm11', charIndex: 43 },
                  { id: 'c-212', symbol: 'B7#9', charIndex: 52, isPassing: true },
                  { id: 'c-213', symbol: 'Ebmaj9', charIndex: 61, isHold: true },
                ],
              },
            ],
          },
        ],
      },
    ],
    footnotes: [
      {
        marker: '*',
        text: 'G7#5 = LH G-F tenths, RH inner voice D -> D# -> E resolving into Cm9',
      },
      {
        marker: '**',
        text: 'Ebm(maj7) -> Ebm6 = minor plagal color; keep top G melody steady over Gb-D -> Gb-C',
      },
      {
        marker: '***',
        text: 'D/F# = F# bass, RH: D-A-C-F# -> Gm9 (deceptive step up before backdoor Db9#11)',
      },
    ],
  };
}

export function createBlankSong(title = 'Untitled Hymn / Standard'): Song {
  const now = new Date().toISOString();
  return {
    id: `song-${Math.random().toString(36).slice(2, 9)}`,
    title,
    subtitle: '',
    key: 'Eb Major',
    timeSignature: '4/4',
    updatedAt: now,
    passes: [
      {
        id: `pass-${Math.random().toString(36).slice(2, 9)}`,
        label: 'PASS 1 - BASE',
        sections: [
          {
            id: `sec-${Math.random().toString(36).slice(2, 9)}`,
            label: 'VERSE',
            lines: [
              {
                id: `line-${Math.random().toString(36).slice(2, 9)}`,
                lineNumber: 'Line 1',
                lyrics: 'Click any syllable to add a chord, or switch to Draw Mode above.',
                chords: [],
              },
            ],
          },
        ],
      },
    ],
    footnotes: [],
  };
}
