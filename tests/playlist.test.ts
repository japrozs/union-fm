import test from "node:test";
import assert from "node:assert/strict";
import { createHmac, pbkdf2Sync, randomBytes } from "node:crypto";
import type { R2Bucket, R2PutOptions } from "@cloudflare/workers-types";
import type { Library } from "../shared/station.ts";
import { rotation, type Playlist } from "../shared/playlist.ts";
import worker from "../worker/index.ts";

const library: Library = { schema: 1, version: "v1", tracks: ["a", "b", "c"].map((id, i) => ({
  id, key: "audio/" + id, etag: id, title: "Song " + id, artist: "Artist",
  durationMs: (i + 1) * 1000,
})) };
const password = randomBytes(12).toString("hex");
const salt = randomBytes(16);
const key = randomBytes(32);
const secret = [salt, createHmac("sha256", key).update(pbkdf2Sync(password, salt, 100000, 32, "sha256")).digest(), key]
  .map(v => v.toString("base64")).join(".");
function station() {
  const allow = { limit: async () => ({ success: true }) };
  let saved: Playlist | undefined;
  let tag = 0;
  const env = {
    API_LIMIT: allow, AUDIO_LIMIT: allow, LOGIN_LIMIT: allow, ADMIN_SECRET: secret,
    MUSIC_BUCKET: {
      get: async (name: string) => {
        if (name === "library.json") return { json: async () => structuredClone(library) };
        if (name === "playlist.json") return saved ? { etag: String(tag), json: async () => saved } : null;
        return { size: 1, body: "a" };
      },
      put: async (name: string, body: string, options: R2PutOptions) => {
        assert.equal(name, "playlist.json");
        assert.deepEqual(options.onlyIf, tag ? { etagMatches: String(tag) } : { etagDoesNotMatch: "*" });
        saved = JSON.parse(body);
        return { etag: String(++tag) };
      },
    } as unknown as R2Bucket,
  };
  function call(path: string, token = "", body?: object | string) {
    return worker.fetch(new Request("https://station/api/" + path, {
      method: typeof body === "string" ? "POST" : body ? "PUT" : "GET",
      body: typeof body === "string" ? body : JSON.stringify(body),
      headers: { Authorization: "Bearer " + token },
    }), env);
  }
  return { call, env };
}

test("admin requires password, verifies signatures and expires sessions", async t => {
  const { call, env } = station();
  let now = 1800000000000;
  t.mock.method(Date, "now", () => now);
  assert.equal((await call("admin/playlist")).status, 401);
  assert.equal((await call("admin/playlist", "", { order: [] })).status, 401);
  assert.equal((await call("admin/login", "", "wrong")).status, 401);
  const { token } = await (await call("admin/login", "", password)).json();
  assert.equal((await call("admin/playlist", token)).status, 200);
  assert.equal((await call("admin/playlist", token.replace(/^./, "9"))).status, 401);
  now += 8 * 3600000;
  assert.equal((await call("admin/playlist", token)).status, 401);
  env.LOGIN_LIMIT = { limit: async () => ({ success: false }) };
  assert.equal((await call("admin/login", "", password)).status, 429);
});

test("admin edits keep the live slot, audio, history and next track consistent", async t => {
  const { call } = station();
  let now = 1800000000500;
  t.mock.method(Date, "now", () => now);
  const { token } = await (await call("admin/login", "", password)).json();
  const before = await (await call("live")).json();
  const { revision, start, tracks, history } = await (await call("admin/playlist", token)).json();
  assert.equal(before.id, "a");
  assert.equal(tracks[0].key, undefined);
  assert.equal(history.length, 20);
  const save = (order: string[]) => call("admin/playlist", token, { order, revision, start });
  for (const order of [["a", "b"], ["a", "a", "c"], ["a", "b", "unknown"]])
    assert.equal((await save(order)).status, 400);
  const update = await (await save(["c", "b", "a"])).json();
  assert.deepEqual(update.history, history);
  assert.equal((await save(["a", "b", "c"])).status, 409);
  const after = await (await call("live")).json();
  assert.deepEqual({ ...after, upcoming: before.upcoming }, before);
  assert.equal(after.upcoming.title, "Song c");
  assert.equal((await call("audio/a")).status, 200);
  now += 500;
  assert.equal((await call("audio/a")).status, 404);
  assert.equal((await call("audio/c")).status, 200);
  const next = await (await call("admin/playlist", token)).json();
  assert.equal(next.history[0].id, "a");
  assert.deepEqual(next.history.slice(1), history.slice(0, 19));
  assert.equal((await call("admin/playlist", token, { revision: update.revision, start, order: ["a", "c", "b"] })).status, 409);
  assert.equal((await call("admin/playlist", token, { revision: next.revision, start: next.start, order: ["a", "c", "b"] })).status, 200);
});

test("sync removes missing tracks, appends new ones and flags matching names", () => {
  const updated = { ...library, tracks: [...library.tracks.slice(1), { ...library.tracks[1], id: "d", etag: "d" }] };
  const schedule = rotation(updated, { order: ["c","a","b"], anchorTrackId: "c", anchorTime: 1000, history: [] });
  const data = schedule.dashboard(1000, "v");
  assert.deepEqual(data.tracks.map(t => t.id), ["c","b","d"]);
  assert.deepEqual(data.duplicates, ["b","d"]);
  assert.equal(schedule.slot(4000)?.track.id, "b");
  assert.equal(schedule.slot(6000)?.track.id, "d");
  assert.equal(schedule.slot(8000)?.track.id, "c");
});

test("production admin can publish to the rotation used by public listeners", async t => {
  const { env } = station();
  const origin = "https://fm.japroz.me";
  const base = "https://union-fm-api.sainijaproz.workers.dev/api/";
  let now = 1800000000500;
  t.mock.method(Date, "now", () => now);
  async function send(path: string, method: string, headers = {}, body?: string) {
    const response = await worker.fetch(new Request(base + path, {
      method, headers: { Origin: origin, ...headers }, body,
    }), env);
    assert.equal(response.headers.get("Access-Control-Allow-Origin"), origin);
    assert.ok(response.ok);
    return response;
  }
  const preflight = await send("admin/playlist", "OPTIONS", {
    "Access-Control-Request-Method": "PUT",
    "Access-Control-Request-Headers": "authorization,content-type",
  });
  assert.match(preflight.headers.get("Access-Control-Allow-Methods")!, /PUT/);
  assert.match(preflight.headers.get("Access-Control-Allow-Headers")!, /authorization/i);
  const { token } = await (await send("admin/login", "POST", {}, password)).json();
  const headers = { Authorization: "Bearer " + token };
  const { revision, start } = await (await send("admin/playlist", "GET", headers)).json();
  await send("admin/playlist", "PUT", headers, JSON.stringify({ revision, start, order: ["a", "c", "b"] }));
  const live = await (await send("live", "GET")).json();
  assert.equal(live.start, start);
  assert.equal(live.upcoming.title, "Song c");
  now += 500;
  assert.equal((await (await send("live", "GET")).json()).id, "c");
});
