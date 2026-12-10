import { promises as fs } from 'node:fs';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { getSheetsDir } from '@/lib/sheets-dir';
import { exportSongToChordPro } from '@/lib/chordpro';
import { Song } from '@/types/chordsketch';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function safeSlug(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '')
      .slice(0, 48) || 'untitled'
  );
}

function safeId(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48) || 'song';
}

async function ensureSheetsDir(): Promise<string> {
  const dir = getSheetsDir();
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

async function readAllDiskSongs(): Promise<Song[]> {
  const dir = await ensureSheetsDir();
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const songs: Song[] = [];

  for (const entry of entries) {
    if (!entry.isFile()) continue;
    if (!entry.name.endsWith('.json') || entry.name === '_state.json') continue;
    try {
      const fullPath = path.join(dir, entry.name);
      const raw = await fs.readFile(fullPath, 'utf8');
      const parsed = JSON.parse(raw) as Song;
      if (parsed && typeof parsed.id === 'string' && Array.isArray(parsed.passes)) {
        songs.push(parsed);
      }
    } catch {
      // skip malformed file
    }
  }

  songs.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  return songs;
}

async function writeSongFiles(song: Song): Promise<{ jsonPath: string; choPath: string }> {
  const dir = await ensureSheetsDir();
  const idPart = safeId(song.id);
  const slugPart = safeSlug(song.title);
  const baseName = `${slugPart}__${idPart}`;

  const existing = await fs.readdir(dir);
  const suffixJson = `__${idPart}.json`;
  const suffixCho = `__${idPart}.cho`;
  for (const fname of existing) {
    if (
      (fname.endsWith(suffixJson) && fname !== `${baseName}.json`) ||
      (fname.endsWith(suffixCho) && fname !== `${baseName}.cho`)
    ) {
      await fs.unlink(path.join(dir, fname)).catch(() => {});
    }
  }

  const jsonPath = path.join(dir, `${baseName}.json`);
  const choPath = path.join(dir, `${baseName}.cho`);

  await fs.writeFile(jsonPath, JSON.stringify(song, null, 2), 'utf8');
  await fs.writeFile(choPath, exportSongToChordPro(song), 'utf8');
  return { jsonPath, choPath };
}

export async function GET() {
  try {
    const dir = await ensureSheetsDir();
    const stateFile = path.join(dir, '_state.json');
    const songs = await readAllDiskSongs();
    let activeSongId: string | null = null;
    try {
      const rawState = await fs.readFile(stateFile, 'utf8');
      const parsedState = JSON.parse(rawState) as { activeSongId?: string };
      activeSongId = parsedState.activeSongId ?? null;
    } catch {
      // state file not created yet
    }

    return NextResponse.json({
      initialized: songs.length > 0,
      sheetsDir: dir,
      songs,
      activeSongId,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to read sheets directory' },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      songs?: Song[];
      activeSongId?: string;
    };

    if (!Array.isArray(body.songs)) {
      return NextResponse.json({ error: 'Missing songs array' }, { status: 400 });
    }

    const dir = await ensureSheetsDir();
    const stateFile = path.join(dir, '_state.json');
    const keepIds = new Set(body.songs.map((s) => safeId(s.id)));

    const existing = await fs.readdir(dir);
    for (const fname of existing) {
      if (fname === '_state.json') continue;
      const m = fname.match(/__([a-zA-Z0-9_-]+)\.(?:json|cho)$/);
      if (m && !keepIds.has(m[1])) {
        await fs.unlink(path.join(dir, fname)).catch(() => {});
      }
    }

    let activeJsonPath = '';
    for (const s of body.songs) {
      const written = await writeSongFiles(s);
      if (s.id === body.activeSongId) {
        activeJsonPath = written.jsonPath;
      }
    }

    const savedAt = new Date().toISOString();
    await fs.writeFile(
      stateFile,
      JSON.stringify({ activeSongId: body.activeSongId ?? body.songs[0]?.id ?? '', savedAt }, null, 2),
      'utf8'
    );

    return NextResponse.json({
      ok: true,
      savedAt,
      sheetsDir: dir,
      activeFile: activeJsonPath || dir,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to save sheets to disk' },
      { status: 500 }
    );
  }
}
