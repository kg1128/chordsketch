import { promises as fs } from 'node:fs';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { Song, SongSnapshot } from '@/types/chordsketch';
import { getSheetsDir } from '@/lib/sheets-dir';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_SNAPSHOTS = 35;

function safeId(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48) || 'song';
}

function getSongArchiveDir(songId: string): string {
  return path.join(getSheetsDir(), 'archive', safeId(songId));
}

export async function GET(req: NextRequest) {
  const songId = req.nextUrl.searchParams.get('songId');
  if (!songId) {
    return NextResponse.json({ snapshots: [] });
  }

  const dir = getSongArchiveDir(songId);
  try {
    const files = await fs.readdir(dir);
    const jsonFiles = files
      .filter((f) => f.endsWith('.json'))
      .sort()
      .reverse()
      .slice(0, MAX_SNAPSHOTS);

    const snapshots: SongSnapshot[] = [];
    for (const fname of jsonFiles) {
      try {
        const raw = await fs.readFile(path.join(dir, fname), 'utf8');
        snapshots.push(JSON.parse(raw) as SongSnapshot);
      } catch {
        // skip
      }
    }
    return NextResponse.json({ snapshots });
  } catch {
    return NextResponse.json({ snapshots: [] });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { song?: Song; reason?: string };
    if (!body.song || typeof body.song.id !== 'string') {
      return NextResponse.json({ error: 'Missing song object' }, { status: 400 });
    }

    const dir = getSongArchiveDir(body.song.id);
    await fs.mkdir(dir, { recursive: true });

    const now = new Date();
    const stamp = now.toISOString().replace(/[:.]/g, '-');
    const snap: SongSnapshot = {
      id: `snap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      songId: body.song.id,
      createdAt: now.toISOString(),
      reason: body.reason || 'Checkpoint',
      song: body.song,
    };

    const filePath = path.join(dir, `${stamp}__${snap.id}.json`);
    await fs.writeFile(filePath, JSON.stringify(snap, null, 2), 'utf8');

    const allFiles = (await fs.readdir(dir)).filter((f) => f.endsWith('.json')).sort().reverse();
    for (const stale of allFiles.slice(MAX_SNAPSHOTS)) {
      await fs.unlink(path.join(dir, stale)).catch(() => {});
    }

    const kept: SongSnapshot[] = [];
    for (const fname of allFiles.slice(0, MAX_SNAPSHOTS)) {
      try {
        const raw = await fs.readFile(path.join(dir, fname), 'utf8');
        kept.push(JSON.parse(raw) as SongSnapshot);
      } catch {
        // ignore
      }
    }

    return NextResponse.json({ ok: true, filePath, snapshots: kept });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to write snapshot' },
      { status: 500 }
    );
  }
}
