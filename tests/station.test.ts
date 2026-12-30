import type { R2Bucket } from "@cloudflare/workers-types";
import test from "node:test";
import assert from "node:assert/strict";
import { at, type Library } from "../shared/station.ts";
import worker from "../worker/index.ts";
import { filename, enrich } from "../scripts/metadata.ts";
import { reconcile } from "../scripts/library.ts";
const allow = { limit: async () => ({ success: true }) };
const a = {
  id: "a",
  title: "Song",
  artist: "Band",
  durationMs: 1000,
  key: "audio/a.mp3",
  etag: "foo",
};
const library: Library = {
  schema: 1,
  version: "1",
  tracks: [a, { ...a, id: "b", durationMs: 2000 }],
};
test("epoch loop and exact boundaries", () => {
  assert.equal(at(library, 999)?.track.id, "a");
  assert.equal(at(library, 1000)?.track.id, "b");
  assert.equal(at(library, 6900)?.start, 6000);
  assert.equal(at({ ...library, tracks: [] }, 0), null);
});
test("clean filenames", () => {
  assert.deepEqual(
    filename("audio/Band - Title (Official Music Video) [HD].MP3"),
    { artist: "Band", title: "Title" },
  );
  assert.equal(filename("audio/Audio.mp3").title, "Audio");
});
test("embedded fields take priority", async (t) => {
  const mock = t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      results: [
        {
          trackName: "SONG",
          artistName: "Band",
          collectionName: "LP",
          artworkUrl100: "https://example.org/100x100bb.jpg",
        },
      ],
    }),
  );
  const result = await enrich("Band - Song.mp3", { title: "Song" });
  assert.equal(result.title, "Song");
  assert.equal(result.artist, "Band");
  assert.equal(result.artwork, "https://example.org/600x600bb.jpg");
  assert.equal(mock.mock.callCount(), 1);
});
test("skip unchanged, preserve ID and remove absent tracks", async () => {
  async function* entries(etag: string) {
    yield { key: a.key, etag };
  }
  const inspect = async () => ({ durationMs: 100, title: "A", artist: "B" });
  const first = await reconcile(undefined, entries("1"), inspect);
  const same = await reconcile(first, entries("1"), async () => assert.fail());
  assert.deepEqual(first, same);
  const changed = await reconcile(first, entries("2"), inspect);
  assert.equal(first.tracks[0].id, changed.tracks[0].id);
  assert.notEqual(first.version, changed.version);
  assert.deepEqual(
    (await reconcile(first, (async function* () {})(), inspect)).tracks,
    [],
  );
});
test("only current audio is served with ranges", async (t) => {
  t.mock.method(Date, "now", () => 3500);
  const env = {
    API_LIMIT: allow, AUDIO_LIMIT: allow,
    MUSIC_BUCKET: {
      get: async (key: string) =>
        key === "playlist.json" ? null : key === "library.json"
          ? { json: async () => library }
          : { body: "ab", size: 10 },
    } as unknown as R2Bucket,
  };
  const get = (path: string) =>
    worker.fetch(
      new Request("https://test/api/" + path, {
        headers: { Range: "bytes=2-3", Origin: "https://fm.japroz.me" },
      }),
      env,
    );
  const live = (await (await get("live")).json()) as Record<string, unknown>;
  assert.equal(live.key, undefined);
  assert.equal(live.start, 3000);
  assert.equal(live.recommendedBy, "dysleks1k");
  assert.equal((await get("audio/b")).status, 404);
  const res = await get("audio/a");
  assert.equal(res.status, 206);
  assert.equal(res.headers.get("Content-Range"), "bytes 2-3/10");
  assert.equal(
    res.headers.get("Access-Control-Allow-Origin"),
    "https://fm.japroz.me",
  );
});

test("failed providers leave usable filename metadata", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({}, { status: 404 }),
  );
  const result = await enrich("audio/Group - Single (Official Audio).mp3", {});
  assert.equal(result.artist, "Group");
  assert.equal(result.title, "Single");
  assert.equal(result.artwork, "/union.svg");
});
test("refuse invalid durations before publication", async () => {
  async function* files() {
    yield { key: a.key, etag: "new" };
  }
  await assert.rejects(
    reconcile(undefined, files(), async () => ({ ...a, durationMs: NaN })),
    /Invalid duration/,
  );
});

test("health checks the scheduled object without exposing storage details", async () => {
  for (const [manifest, file, status] of [
    [library, { size: 100, etag: "foo" }, 200],
    [library, { size: 0, etag: "foo" }, 503],
    [library, { size: 100, etag: "old" }, 503],
    [library, null, 503],
    [{ ...library, tracks: [] }, null, 503],
    [null, null, 503],
  ] as const) {
    const response = await worker.fetch(new Request("https://test/api/health"), {
      API_LIMIT: allow, AUDIO_LIMIT: allow,
      MUSIC_BUCKET: {
        get: async (key: string) => key === "playlist.json" ? null : manifest && { json: async () => manifest },
        head: async () => file,
      } as unknown as R2Bucket,
    });
    assert.equal(response.status, status);
    assert.deepEqual(await response.json(), { status: status === 200 ? "ok" : "unavailable" });
    assert.equal(response.headers.get("Cache-Control"), "no-store");
  }
});

test("limits use the edge IP before R2 access and skip preflights", async () => {
  const calls: string[] = [];
  const deny = (name: string) => ({
    async limit({ key }: { key: string }) {
      calls.push(name + ":" + key);
      return { success: false };
    },
  });
  const env = {
    API_LIMIT: deny("api"), AUDIO_LIMIT: deny("audio"),
    MUSIC_BUCKET: {} as R2Bucket,
  };
  for (const path of ["health", "live", "time", "audio/a"]) {
    const url = "https://test/api/" + path;
    const headers = { "CF-Connecting-IP": "192.0.2.1", Origin: "http://localhost:3000" };
    const preflight = await worker.fetch(new Request(url, { method: "OPTIONS", headers }), env);
    assert.equal(preflight.status, 204);
    const response = await worker.fetch(new Request(url, { headers }), env);
    assert.equal(response.status, 429);
    assert.equal(response.headers.get("Retry-After"), "60");
    assert.equal(response.headers.get("Access-Control-Allow-Origin"), headers.Origin);
  }
  assert.deepEqual(calls, ["api", "api", "api", "audio"].map(name => name + ":192.0.2.1"));
});

test("a track without a recommendation omits the credit", async (t) => {
  t.mock.method(Date, "now", () => 1500);
  const response = await worker.fetch(new Request("https://test/api/live"), {
    API_LIMIT: allow, AUDIO_LIMIT: allow,
    MUSIC_BUCKET: {
      get: async (key: string) => key === "playlist.json" ? null : ({ json: async () => library }),
    } as unknown as R2Bucket,
  });
  const live = await response.json();
  assert.equal(live.id, "b");
  assert.equal("recommendedBy" in live, false);
});

test("clean cached video titles without downloading the audio again", async () => {
  const title = "Central Cee x Dave - Trojan Horse (Lyrics)";
  const track = { ...a, title, artist: "Central Cee", album: title };
  async function* entries() { yield { key: a.key, etag: a.etag }; }
  const result = await reconcile({ ...library, tracks: [track] }, entries(), async () => assert.fail());
  assert.equal(result.tracks[0].title, "Trojan Horse");
  assert.equal(result.tracks[0].artist, "Central Cee x Dave");
  assert.equal(result.tracks[0].album, undefined);
});

test("clean embedded video tags and preserve genuine subtitles", async () => {
  const info = { artist: "Band", album: "Album", artwork: "/cover.jpg" };
  for (const [title, expected] of [
    ["Band - Song [Official Music Video]", "Song"],
    ["Song (Lyrics)", "Song"],
    ["Song - Part II (Remix)", "Song - Part II (Remix)"],
  ]) {
    assert.equal((await enrich(a.key, { ...info, title })).title, expected);
  }
});
