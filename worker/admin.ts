import type { R2Bucket, RateLimit } from "@cloudflare/workers-types";
import type { Library } from "../shared/station.ts";
import { rotation, type Playlist } from "../shared/playlist.ts";

export type Env = {
  MUSIC_BUCKET: R2Bucket;
  API_LIMIT: RateLimit;
  AUDIO_LIMIT: RateLimit;
  LOGIN_LIMIT?: RateLimit;
  ADMIN_SECRET?: string;
};
const bytes = new TextEncoder();
const decode = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const encode = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b)));
const fail = (error: string, status: number) => Response.json({ error }, { status });

export async function authorize(req: Request, env: Env, login: boolean) {
  if (!env.ADMIN_SECRET) return fail("Admin access has not been configured.", 503);
  const [salt, verifier, signingKey] = env.ADMIN_SECRET.split(".");
  const key = await crypto.subtle.importKey("raw", decode(signingKey),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
  if (login) {
    const password = await req.text();
    if (!password || password.length > 256) return fail("Invalid password.", 401);
    const material = await crypto.subtle.importKey("raw", bytes.encode(password), "PBKDF2", false, ["deriveBits"]);
    const derived = await crypto.subtle.deriveBits({
      name: "PBKDF2", salt: decode(salt), iterations: 100000, hash: "SHA-256",
    }, material, 256);
    if (!await crypto.subtle.verify("HMAC", key, decode(verifier), derived))
      return fail("Invalid password.", 401);
    const expires = String(Date.now() + 8 * 60 * 60 * 1000);
    const signature = await crypto.subtle.sign("HMAC", key, bytes.encode(expires));
    return Response.json({ token: expires + "." + encode(signature) });
  }
  const match = /^Bearer (\d{13})\.([A-Za-z0-9+/]{43}=)$/.exec(req.headers.get("Authorization") ?? "");
  if (!match || Number(match[1]) <= Date.now() ||
      !await crypto.subtle.verify("HMAC", key, decode(match[2]), bytes.encode(match[1])))
    return fail("Sign in again.", 401);
  return null;
}

export async function readPlaylist(bucket: R2Bucket) {
  const file = await bucket.get("playlist.json");
  return { playlist: await file?.json<Playlist>(), etag: file?.etag };
}

export async function admin(req: Request, bucket: R2Bucket, library: Library) {
  const { playlist, etag } = await readPlaylist(bucket);
  const schedule = rotation(library, playlist);
  const revision = library.version + ":" + (etag ?? "");
  const now = Date.now();
  const current = schedule.slot(now);
  if (!current) return fail("No songs in the library.", 409);
  if (req.method === "GET") return Response.json(schedule.dashboard(now, revision));
  const body = await req.json().catch(() => null);
  if (!body || !Array.isArray(body.order)) return fail("Invalid playlist.", 400);
  if (body.revision !== revision || body.start !== current.start)
    return fail("The track or playlist changed. Refresh before saving.", 409);
  const ids = new Set(library.tracks.map(t => t.id));
  const order: string[] = body.order;
  if (order.length !== ids.size || !order.every(id => ids.delete(id)))
    return fail("Include every song exactly once.", 400);
  const next: Playlist = {
    order, anchorTrackId: current.track.id, anchorTime: current.start,
    history: schedule.history(current.start),
  };
  const saved = await bucket.put("playlist.json", JSON.stringify(next), {
    onlyIf: etag ? { etagMatches: etag } : { etagDoesNotMatch: "*" },
    httpMetadata: { contentType: "application/json" },
  });
  if (!saved) return fail("Another edit was saved. Refresh before saving.", 409);
  return Response.json(rotation(library, next).dashboard(Date.now(), library.version + ":" + saved.etag));
}

export async function editLibrary(req: Request, bucket: R2Bucket) {
  const file = await bucket.get("library.json");
  if (!file) return fail("The library is unavailable.", 503);
  const library = await file.json<Library>();
  if (library.schema !== 1) return fail("Unexpected library format.", 500);
  if (req.method === "GET")
    return Response.json({ tracks: library.tracks, revision: file.etag });
  if (req.method !== "PUT") return new Response(null, { status: 405 });

  const body = await req.json().catch(() => null) as {
    id?: unknown; revision?: unknown; title?: unknown; artist?: unknown;
    album?: unknown; artwork?: unknown;
  } | null;
  if (!body || typeof body.id !== "string" || typeof body.revision !== "string")
    return fail("Invalid metadata edit.", 400);
  if (body.revision !== file.etag) return fail("The library changed. Reload before saving.", 409);
  const index = library.tracks.findIndex(track => track.id === body.id);
  if (index < 0) return fail("Song not found.", 404);
  const title = typeof body.title === "string" ? body.title.trim() : "";
  const artist = typeof body.artist === "string" ? body.artist.trim() : "";
  const album = typeof body.album === "string" ? body.album.trim() : "";
  const artwork = typeof body.artwork === "string" ? body.artwork.trim() : "";
  if (!title || !artist || title.length > 200 || artist.length > 200 || album.length > 200)
    return fail("Add a title and artist. Text fields must be 200 characters or fewer.", 400);
  if (artwork) {
    try {
      const url = new URL(artwork);
      if (!(["https:", "http:"].includes(url.protocol))) throw Error();
    } catch {
      return fail("Artwork must be an http or https image URL.", 400);
    }
  }
  const track = library.tracks[index];
  library.tracks[index] = {
    ...track,
    title,
    artist,
    ...(album ? { album } : { album: undefined }),
    ...(artwork ? { artwork } : {}),
  };
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(library.tracks))));
  library.version = [...digest].map(byte => byte.toString(16).padStart(2, "0")).join("");
  const saved = await bucket.put("library.json", JSON.stringify(library), {
    onlyIf: { etagMatches: file.etag },
    httpMetadata: { contentType: "application/json" },
  });
  if (!saved) return fail("Another edit was saved. Reload before trying again.", 409);
  return Response.json({ tracks: library.tracks, revision: saved.etag });
}
