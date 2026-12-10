import path from 'node:path';

/** Folder where sheets are saved. Set CHORDSKETCH_SHEETS_DIR to use another folder. */
export function getSheetsDir(): string {
  return process.env.CHORDSKETCH_SHEETS_DIR || path.join(process.cwd(), 'sheets');
}
