import { del, get, set } from 'idb-keyval';
import { Song, SongSnapshot } from '@/types/chordsketch';
import { createStarterSong } from './sample-song';

const SONGS_KEY = 'chordsketch:songs:v1';
const ACTIVE_ID_KEY = 'chordsketch:activeSongId:v1';
const SNAPSHOTS_PREFIX = 'chordsketch:snapshots:v1:';
const MAX_SNAPSHOTS_PER_SONG = 35;

export interface DiskSaveStatus {
  ok: boolean;
  savedAt?: string;
  activeFile?: string;
  sheetsDir?: string;
  error?: string;
}

function mergeSongsPreferNewer(diskSongs: Song[], localSongs: Song[]): { merged: Song[]; needsPush: boolean } {
  const byId = new Map<string, Song>();
  let needsPush = false;

  for (const d of diskSongs) {
    byId.set(d.id, d);
  }

  for (const loc of localSongs) {
    const existing = byId.get(loc.id);
    if (!existing) {
      byId.set(loc.id, loc);
      needsPush = true;
    } else if ((loc.updatedAt || '') > (existing.updatedAt || '')) {
      byId.set(loc.id, loc);
      needsPush = true;
    }
  }

  const merged = [...byId.values()].sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  return { merged, needsPush };
}

export async function loadSongLibrary(): Promise<{
  songs: Song[];
  activeSongId: string;
  diskStatus?: DiskSaveStatus;
}> {
  if (typeof window === 'undefined') {
    const starter = createStarterSong();
    return { songs: [starter], activeSongId: starter.id };
  }

  let localSongs: Song[] = [];
  let localActiveId: string | undefined;
  try {
    localSongs = (await get<Song[]>(SONGS_KEY)) ?? [];
    localActiveId = await get<string>(ACTIVE_ID_KEY);
  } catch {
    // ignore idb read error
  }

  try {
    const res = await fetch('/api/sheets', { cache: 'no-store' });
    if (res.ok) {
      const data = (await res.json()) as {
        initialized: boolean;
        sheetsDir: string;
        songs: Song[];
        activeSongId: string | null;
      };

      if (!data.initialized || data.songs.length === 0) {
        // First disk initialization: migrate any existing browser IndexedDB work to disk!
        const seedSongs = localSongs.length > 0 ? localSongs : [createStarterSong()];
        const activeId =
          localActiveId && seedSongs.some((s) => s.id === localActiveId)
            ? localActiveId
            : seedSongs[0].id;

        const saveRes = await saveSongLibrary(seedSongs, activeId);

        // Migrate any existing local snapshots to disk too
        for (const s of seedSongs) {
          const localSnaps = (await get<SongSnapshot[]>(`${SNAPSHOTS_PREFIX}${s.id}`).catch(() => [])) ?? [];
          for (const snap of [...localSnaps].reverse()) {
            await fetch('/api/sheets/snapshots', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ song: snap.song, reason: snap.reason }),
            }).catch(() => {});
          }
        }

        return { songs: seedSongs, activeSongId: activeId, diskStatus: saveRes };
      }

      // Disk already has files: merge in case this browser has newer local edits
      const { merged, needsPush } = mergeSongsPreferNewer(data.songs, localSongs);
      const preferredId = data.activeSongId || localActiveId || merged[0].id;
      const activeId = merged.some((s) => s.id === preferredId) ? preferredId : merged[0].id;

      await set(SONGS_KEY, merged).catch(() => {});
      await set(ACTIVE_ID_KEY, activeId).catch(() => {});

      if (needsPush) {
        const pushed = await saveSongLibrary(merged, activeId);
        return { songs: merged, activeSongId: activeId, diskStatus: pushed };
      }

      return {
        songs: merged,
        activeSongId: activeId,
        diskStatus: { ok: true, sheetsDir: data.sheetsDir, activeFile: data.sheetsDir },
      };
    }
  } catch {
    // Fallback to IndexedDB if server is unreachable
  }

  const fallbackSongs = localSongs.length > 0 ? localSongs : [createStarterSong()];
  const fallbackActive =
    localActiveId && fallbackSongs.some((s) => s.id === localActiveId)
      ? localActiveId
      : fallbackSongs[0].id;
  return {
    songs: fallbackSongs,
    activeSongId: fallbackActive,
    diskStatus: { ok: false, error: 'Offline (saved to browser cache only)' },
  };
}

export async function saveSongLibrary(
  songs: Song[],
  activeSongId: string
): Promise<DiskSaveStatus> {
  if (typeof window === 'undefined') return { ok: false };

  try {
    await set(SONGS_KEY, songs);
    await set(ACTIVE_ID_KEY, activeSongId);
  } catch {
    // ignore idb mirror warning
  }

  try {
    const res = await fetch('/api/sheets', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ songs, activeSongId }),
    });
    const json = (await res.json()) as {
      ok?: boolean;
      savedAt?: string;
      activeFile?: string;
      sheetsDir?: string;
      error?: string;
    };
    if (!res.ok || !json.ok) {
      return { ok: false, error: json.error || `Disk save HTTP ${res.status}` };
    }
    return {
      ok: true,
      savedAt: json.savedAt,
      activeFile: json.activeFile,
      sheetsDir: json.sheetsDir,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Disk save network error',
    };
  }
}

export async function loadSnapshots(songId: string): Promise<SongSnapshot[]> {
  if (typeof window === 'undefined') return [];
  try {
    const res = await fetch(`/api/sheets/snapshots?songId=${encodeURIComponent(songId)}`, {
      cache: 'no-store',
    });
    if (res.ok) {
      const json = (await res.json()) as { snapshots?: SongSnapshot[] };
      if (Array.isArray(json.snapshots)) {
        return json.snapshots;
      }
    }
  } catch {
    // fallback to idb
  }
  try {
    return (await get<SongSnapshot[]>(`${SNAPSHOTS_PREFIX}${songId}`)) ?? [];
  } catch {
    return [];
  }
}

export async function saveSnapshot(song: Song, reason: string): Promise<SongSnapshot[]> {
  if (typeof window === 'undefined') return [];

  // Mirror locally
  let localUpdated: SongSnapshot[] = [];
  try {
    const key = `${SNAPSHOTS_PREFIX}${song.id}`;
    const existing = (await get<SongSnapshot[]>(key)) ?? [];
    const entry: SongSnapshot = {
      id: `snap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      songId: song.id,
      createdAt: new Date().toISOString(),
      reason,
      song: structuredClone(song),
    };
    localUpdated = [entry, ...existing].slice(0, MAX_SNAPSHOTS_PER_SONG);
    await set(key, localUpdated);
  } catch {
    // ignore
  }

  try {
    const res = await fetch('/api/sheets/snapshots', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ song, reason }),
    });
    if (res.ok) {
      const json = (await res.json()) as { snapshots?: SongSnapshot[] };
      if (Array.isArray(json.snapshots)) {
        return json.snapshots;
      }
    }
  } catch {
    // fallback
  }

  return localUpdated;
}

export async function deleteSnapshotsForSong(songId: string): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    await del(`${SNAPSHOTS_PREFIX}${songId}`);
  } catch {
    // ignore
  }
}
