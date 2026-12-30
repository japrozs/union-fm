import { cleanTags, stripVideoLabel } from "../shared/titles.ts";
import { setTimeout as wait } from "node:timers/promises";
type Info = {
  title?: string;
  artist?: string;
  album?: string;
  artwork?: string;
};
export function filename(key: string) {
  const name = key
    .split("/")
    .pop()!
    .replace(/\.mp3$/i, "")
    .replace(/_/g, " ")
    .trim();
  const cleaned = stripVideoLabel(name);
  const parts = cleaned.split(/\s+[-–—]\s+/);
  return {
    artist: parts.length > 1 ? parts.shift() : undefined,
    title: parts.join(" - ") || "Untitled",
  };
}
const normalize = (s = "") =>
  s
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
let last = 0;
async function lookup<T>(url: string, token?: string): Promise<T | undefined> {
  try {
    await wait(Math.max(0, last + 1100 - Date.now()));
    last = Date.now();
    const r = await fetch(url, {
      headers: {
        "User-Agent": "UnionFM/1.0 (https://fm.japroz.me)",
        ...(token ? { Authorization: "Bearer " + token } : {}),
      },
      signal: AbortSignal.timeout(7000),
    });
    if (r.ok) return (await r.json()) as T;
    if (r.status !== 404) console.warn(new URL(url).host, r.status);
  } catch {
    console.warn("Lookup failed:", new URL(url).host);
  }
}
export async function enrich(key: string, info: Info) {
  info = cleanTags(info);
  const fallback = filename(key);
  const title = info.title || fallback.title,
    artist = info.artist || fallback.artist;
  const term = encodeURIComponent([artist, title].filter(Boolean).join(" "));
  function accept(candidate: Info) {
    if (
      normalize(candidate.title) !== normalize(title) ||
      (artist && normalize(candidate.artist) !== normalize(artist))
    )
      return false;
    info.title ||= candidate.title;
    info.artist ||= candidate.artist;
    info.album ||= candidate.album;
    info.artwork ||= candidate.artwork;
    return true;
  }
  const missing = () =>
    !info.title || !info.artist || !info.album || !info.artwork;
  if (missing()) {
    const data = await lookup<{
      results: {
        trackName: string;
        artistName: string;
        collectionName: string;
        artworkUrl100?: string;
      }[];
    }>("https://itunes.apple.com/search?entity=song&limit=10&term=" + term);
    data?.results?.some((x) =>
      accept({
        title: x.trackName,
        artist: x.artistName,
        album: x.collectionName,
        artwork: x.artworkUrl100?.replace("100x100bb", "600x600bb"),
      }),
    );
  }
  if (missing()) {
    const data = await lookup<{
      recordings: {
        title: string;
        "artist-credit"?: { name: string }[];
        releases?: { id: string; title: string }[];
      }[];
    }>(
      "https://musicbrainz.org/ws/2/recording?fmt=json&limit=10&query=" + term,
    );
    for (const x of data?.recordings || []) {
      if (
        !accept({
          title: x.title,
          artist: x["artist-credit"]?.[0]?.name,
          album: x.releases?.[0]?.title,
        })
      )
        continue;
      for (const release of x.releases?.slice(0, 2) || []) {
        if (info.artwork) break;
        const cover = await lookup<{
          images: {
            front: boolean;
            thumbnails?: { "500"?: string; small?: string };
          }[];
        }>("https://coverartarchive.org/release/" + release.id);
        const thumbs = cover?.images?.find((i) => i.front)?.thumbnails;
        info.artwork = (thumbs?.[500] || thumbs?.small)?.replace(
          /^http:/,
          "https:",
        );
      }
      break;
    }
  }
  if (missing() && process.env.GENIUS_TOKEN) {
    const data = await lookup<{
      response: {
        hits: {
          result: {
            title: string;
            primary_artist: { name: string };
            song_art_image_url: string;
          };
        }[];
      };
    }>("https://api.genius.com/search?q=" + term, process.env.GENIUS_TOKEN);
    data?.response?.hits?.some(({ result: x }) =>
      accept({
        title: x.title,
        artist: x.primary_artist.name,
        artwork: x.song_art_image_url,
      }),
    );
  }
  return {
    ...info,
    title: info.title || title,
    artist: info.artist || artist || "Unknown artist",
    artwork: info.artwork || "/union.svg",
  };
}
