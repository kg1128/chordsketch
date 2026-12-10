import { Song } from '@/types/chordsketch';
import { createStarterSong } from './sample-song';
import greatIsThyFaithfulness from './samples/great-is-thy-faithfulness.json';
import kyogenshou from './samples/kyogenshou.json';
import misty from './samples/misty.json';
import oComeAllYeFaithful from './samples/o-come-all-ye-faithful.json';

/** Misty and Kyogenshou are under copyright, so their lyric lines are blank ("_" marks each chord). */
export const SAMPLE_SHEETS: Song[] = [
  misty,
  kyogenshou,
  greatIsThyFaithfulness,
  oComeAllYeFaithful,
  createStarterSong(),
];

/** Returns a sample with its own id, so loading it never replaces a sheet you edited. */
export function copySampleSheet(sample: Song): Song {
  return {
    ...structuredClone(sample),
    id: `song-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    updatedAt: new Date().toISOString(),
  };
}
