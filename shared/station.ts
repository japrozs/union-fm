export type Track = {
  id: string;
  key: string;
  etag: string;
  durationMs: number;
  title: string;
  artist: string;
  recommendedBy?: string;
  album?: string;
  artwork?: string;
};
export type Library = { schema: 1; version: string; tracks: Track[]; contributors?: string[] };
export type Broadcast = Omit<Track, "key" | "etag"> & {
  recommendedBy?: string;
  upcoming?: Pick<Track, "title" | "artist">;
  start: number;
  now: number;
  version: string;
};
export function at(library: Library, now: number) {
  const total = library.tracks.reduce((n, t) => n + t.durationMs, 0);
  if (!total) return null;
  let offset = now % total;
  for (const track of library.tracks) {
    if (offset < track.durationMs) return { track, start: now - offset };
    offset -= track.durationMs;
  }
  return null;
}
