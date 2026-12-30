import type { Library, Track } from "../shared/station.ts";

// Map exact R2 keys to Instagram handles without @. Use null to omit a credit.
const credits: Record<string, string | null> = {
  "audio/Burna Boy - Gbona [Official Music Video].mp3": "dysleks1k",
};

// Remove sample credits by setting this to false once real submissions arrive.
const showSamples = true;

export function recommendedBy(library: Library, track: Track) {
  const handle = Object.hasOwn(credits, track.key)
    ? credits[track.key]
    : showSamples && library.tracks.indexOf(track) % 3 === 0
      ? "dysleks1k"
      : undefined;
  return handle && /^[a-z0-9_][a-z0-9._]{0,29}$/i.test(handle) ? handle : undefined;
}

export function contributors(library: Library) {
  const handles = new Set<string>();
  for (const track of library.tracks) {
    if (!Object.hasOwn(credits, track.key)) continue;
    const handle = credits[track.key];
    if (handle && /^[a-z0-9_][a-z0-9._]{0,29}$/i.test(handle)) handles.add(handle);
  }
  return [...handles].sort((a, b) => a.localeCompare(b));
}
