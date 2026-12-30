import { cleanTags } from "../shared/titles.ts";
import { contributors, recommendedBy } from "./recommendations.ts";
import type { R2Bucket } from "@cloudflare/workers-types";
import { admin, authorize, editLibrary, readPlaylist, type Env } from "./admin.ts";
import { rotation } from "../shared/playlist.ts";
import { type Library, type Broadcast } from "../shared/station.ts";
let cached: { bucket: R2Bucket; library: Library; expires: number } | undefined;
async function read(bucket: R2Bucket, fresh = false) {
  if (!fresh && cached?.bucket === bucket && Date.now() < cached.expires) return cached.library;
  const file = await bucket.get("library.json");
  if (!file) return null;
  const library = await file.json<Library>();
  if (library.schema !== 1) throw Error("Unexpected schema");
  for (const track of library.tracks) Object.assign(track, cleanTags(track));
  cached = { bucket, library, expires: Date.now() + 15000 };
  return library;
}
function health(ok: boolean) {
  return Response.json({ status: ok ? "ok" : "unavailable" }, {
    status: ok ? 200 : 503,
  });
}

async function route(req: Request, env: Env) {
  const bucket = env.MUSIC_BUCKET;
  const path = new URL(req.url).pathname;
  if (req.method === "OPTIONS") return new Response(null, { status: 204 });
  if (["/api/admin/login", "/api/admin/playlist", "/api/admin/library"].includes(path)) {
    const login = path.endsWith("/login");
    if (login ? req.method !== "POST" : !["GET", "PUT"].includes(req.method))
      return new Response(null, { status: 405 });
    const error = await authorize(req, env, login);
    if (error) return error;
    if (path === "/api/admin/library") {
      const response = await editLibrary(req, bucket);
      if (req.method === "PUT" && response.ok) cached = undefined;
      return response;
    }
    const library = await read(bucket, req.method === "PUT");
    if (!library) return new Response(null, { status: 503 });
    return admin(req, bucket, library);
  }
  if (req.method !== "GET") return new Response(null, { status: 405 });
  if (path === "/api/time") return Response.json({ time: Date.now() });
  if (path === "/api/health") {
    const library = await read(bucket);
    const track = library && rotation(library, (await readPlaylist(bucket)).playlist).slot(Date.now())?.track;
    if (!track || !track.key || !track.etag) return health(false);
    const file = await bucket.head(track.key);
    return health(!!file && file.size > 0 && file.etag === track.etag);
  }
  if (path !== "/api/live" && path !== "/api/contributors" && !path.startsWith("/api/audio/"))
    return new Response(null, { status: 404 });
  const library = await read(bucket);
  if (!library) return new Response(null, { status: 503 });
  if (path === "/api/contributors")
    return Response.json({ contributors: contributors(library) });
  const schedule = rotation(library, (await readPlaylist(bucket)).playlist);
  const now = Date.now();
  const slot = schedule.slot(now);
  if (!slot) return new Response(null, { status: 503 });
  const { track, start } = slot;
  const { key, etag, ...publicTrack } = track;
  if (path === "/api/live") {
    const upcoming = schedule.slot(start + track.durationMs)?.track;
    return Response.json({
      ...publicTrack,
      recommendedBy: recommendedBy(library, track),
      upcoming: upcoming && { title: upcoming.title, artist: upcoming.artist },
      start,
      now,
      version: library.version,
    } satisfies Broadcast);
  }
  if (path !== "/api/audio/" + track.id)
    return new Response(null, { status: 404 });
  const raw = req.headers.get("Range");
  const match = raw?.match(/^bytes=(\d+)-(\d*)$/);
  if (raw && (!match || Number(match[2] || Infinity) < Number(match[1])))
    return new Response(null, { status: 416 });
  const offset = Number(match?.[1] || 0);
  const file = await bucket.get(key, {
    onlyIf: { etagMatches: etag },
    range: match
      ? {
          offset,
          ...(match[2] ? { length: Number(match[2]) - offset + 1 } : {}),
        }
      : undefined,
  });
  if (!file || !("body" in file)) return new Response(null, { status: 409 });
  const headers = new Headers({
    "Content-Type": "audio/mpeg",
    "Accept-Ranges": "bytes",
  });
  if (match) {
    const end = Math.min(file.size - 1, Number(match[2] || Infinity));
    if (offset > end)
      return new Response(null, {
        status: 416,
        headers: { "Content-Range": "bytes */" + file.size },
      });
    headers.set("Content-Range", `bytes ${offset}-${end}/${file.size}`);
    headers.set("Content-Length", String(end - offset + 1));
  } else headers.set("Content-Length", String(file.size));
  return new Response(file.body as unknown as BodyInit, {
    headers,
    status: match ? 206 : 200,
  });
}
export default {
  async fetch(req: Request, env: Env) {
    const path = new URL(req.url).pathname;
    let response: Response;
    try {
      const limiter = path === "/api/admin/login" ? env.LOGIN_LIMIT ?? env.API_LIMIT : path.startsWith("/api/audio/") ? env.AUDIO_LIMIT : env.API_LIMIT;
      const key = req.headers.get("CF-Connecting-IP") || "local";
      if (req.method !== "OPTIONS" && !(await limiter.limit({ key })).success) {
        response = Response.json({ error: "Too many requests" }, {
          status: 429, headers: { "Retry-After": "60" },
        });
      } else {
        response = await route(req, env);
      }
    } catch (error) {
      console.error(error);
      response = path === "/api/health" ? health(false) : new Response(null, { status: 503 });
    }
    const origin = req.headers.get("Origin") || "";
    if (
      [
        "https://fm.japroz.me",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
      ].includes(origin)
    )
      response.headers.set("Access-Control-Allow-Origin", origin);
    response.headers.set("Vary", "Origin");
    response.headers.set("Access-Control-Allow-Headers", "Range, Authorization, Content-Type");
    response.headers.set("Access-Control-Allow-Methods", "GET, POST, PUT, OPTIONS");
    response.headers.set("Cache-Control", "no-store");
    return response;
  },
};
