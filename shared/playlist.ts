import { at, type Library, type Track } from "./station.ts";

export type Song = Pick<Track, "id" | "title" | "artist" | "durationMs">;
type Entry = Song & { start: number };
export type Playlist = {
  order: string[];
  anchorTrackId: string;
  anchorTime: number;
  history: Entry[];
};
export type Dashboard = {
  tracks: Song[];
  current: string;
  start: number;
  now: number;
  history: Entry[];
  revision: string;
  duplicates: string[];
};

function song({ id, title, artist, durationMs }: Track): Song {
  return { id, title, artist, durationMs };
}

export function rotation(library: Library, playlist?: Playlist) {
  const remaining = new Map(library.tracks.map(t => [t.id, t]));
  const tracks: Track[] = [];
  for (const id of playlist?.order ?? []) {
    const track = remaining.get(id);
    if (track) tracks.push(track);
    remaining.delete(id);
  }
  for (const track of remaining.values()) tracks.push(track);
  const ordered = { ...library, tracks };
  const anchor = tracks.findIndex(t => t.id === playlist?.anchorTrackId);
  const origin = playlist ? playlist.anchorTime -
    tracks.slice(0, Math.max(0, anchor)).reduce((sum, t) => sum + t.durationMs, 0) : 0;

  function slot(now: number) {
    const result = at(ordered, now - origin);
    return result && { track: result.track, start: origin + result.start };
  }

  function history(start: number) {
    const entries: Entry[] = [];
    let cursor = start;
    while (entries.length < 20 && cursor > (playlist?.anchorTime ?? 0)) {
      const previous = slot(cursor - 1);
      if (!previous || previous.start >= cursor) break;
      entries.push({ ...song(previous.track), start: previous.start });
      cursor = previous.start;
    }
    return entries.concat(playlist?.history ?? []).slice(0, 20);
  }

  function dashboard(now: number, revision: string): Dashboard {
    const current = slot(now)!;
    const duplicates = new Set<string>();
    const seen = new Map<string, string>();
    for (const t of tracks) {
      const name = [t.artist, t.title].map(s => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "")).join("/");
      for (const key of ["name/" + name, "file/" + t.etag]) {
        const other = seen.get(key);
        if (other) {
          duplicates.add(other);
          duplicates.add(t.id);
        }
        seen.set(key, t.id);
      }
    }
    return {
      tracks: tracks.map(song), current: current.track.id, start: current.start, now,
      history: history(current.start), revision, duplicates: [...duplicates],
    };
  }
  return { slot, history, dashboard };
}
