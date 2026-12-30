import { cleanTags } from "../shared/titles.ts";
import { createHash } from "node:crypto";
import type { Library, Track } from "../shared/station.ts";
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
type Entry = Pick<Track, "key" | "etag">;
export async function reconcile(
  old: Library | undefined,
  entries: AsyncIterable<Entry>,
  inspect: (entry: Entry) => Promise<Omit<Track, "key" | "etag" | "id">>,
) {
  const previous = new Map(old?.tracks.map((t) => [t.key, t]));
  const tracks: Track[] = [];
  for await (const entry of entries) {
    const found = previous.get(entry.key);
    if (found?.etag === entry.etag) {
      tracks.push({ ...found, ...cleanTags(found) });
      continue;
    }
    const data = await inspect(entry);
    if (!Number.isSafeInteger(data.durationMs) || data.durationMs <= 0)
      throw Error("Invalid duration " + entry.key);
    tracks.push({ ...entry, id: hash(entry.key), ...data });
  }
  tracks.sort((a, b) => a.id.localeCompare(b.id));
  return {
    schema: 1,
    version: hash(JSON.stringify(tracks)),
    tracks,
  } satisfies Library;
}
