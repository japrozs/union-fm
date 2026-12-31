import {
  S3Client,
  GetObjectCommand,
  PutObjectCommand,
  paginateListObjectsV2,
  NoSuchKey,
} from "@aws-sdk/client-s3";
import { parseBuffer, selectCover } from "music-metadata";
import sharp from "sharp";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { enrich } from "./metadata.ts";
import { reconcile } from "./library.ts";
import { contributors } from "../worker/recommendations.ts";
import type { Library } from "../shared/station.ts";
function required(name: string) {
  const value = process.env[name]?.trim();
  if (!value) throw Error("Missing " + name);
  return value;
}
const account = required("R2_ACCOUNT_ID");
if (!/^[a-f0-9]{32}$/i.test(account)) throw Error("Invalid account ID");
const client = new S3Client({
  region: "auto",
  endpoint: "https://" + account + ".r2.cloudflarestorage.com",
  credentials: {
    accessKeyId: required("R2_ACCESS_KEY_ID"),
    secretAccessKey: required("R2_SECRET_ACCESS_KEY"),
  },
  requestChecksumCalculation: "WHEN_REQUIRED",
});
const Bucket = "union-fm",
  Key = "library.json";
function submittedByArg() {
  const args = process.argv.slice(2);
  const option = args.find((arg) => arg === "--submitted-by" || arg.startsWith("--submitted-by="));
  if (!option) return undefined;
  const raw = option.includes("=") ? option.slice(option.indexOf("=") + 1) : args[args.indexOf(option) + 1];
  if (!raw || raw.startsWith("--")) throw Error("Use --submitted-by <Instagram handle or profile URL>.");
  let handle = raw.trim().replace(/^@/, "");
  if (/^https?:\/\//i.test(handle)) {
    const url = new URL(handle);
    if (!/^(www\.)?instagram\.com$/i.test(url.hostname))
      throw Error("The submitted-by URL must be an Instagram profile link.");
    handle = url.pathname.split("/").filter(Boolean)[0] || "";
  }
  if (!/^[a-z0-9_][a-z0-9._]{0,29}$/i.test(handle))
    throw Error("Use a valid Instagram handle or profile URL for --submitted-by.");
  return handle;
}
const submittedBy = submittedByArg();
let old: Library | undefined, etag: string | undefined;
try {
  const result = await client.send(new GetObjectCommand({ Bucket, Key }));
  etag = result.ETag;
  old = JSON.parse(await result.Body!.transformToString());
  if (old?.schema !== 1 || !etag) throw Error("Unsupported manifest");
} catch (e) {
  if (!(e instanceof NoSuchKey)) throw e;
}
async function* list() {
  for await (const page of paginateListObjectsV2(
    { client },
    { Bucket, Prefix: "audio/" },
  )) {
    for (const item of page.Contents || [])
      if (item.Key && /\.mp3$/i.test(item.Key) && item.ETag)
        yield { key: item.Key, etag: item.ETag.replaceAll('"', "") };
  }
}
const library: Library = await reconcile(old, list(), async ({ key, etag }) => {
  console.log("Reading", key);
  const file = await client.send(
    new GetObjectCommand({ Bucket, Key: key, IfMatch: '"' + etag + '"' }),
  );
  const { common, format } = await parseBuffer(
    await file.Body!.transformToByteArray(),
    "audio/mpeg",
    { duration: true },
  );
  const picture = common.picture?.length ? selectCover(common.picture) : undefined;
  let artwork: string | undefined;
  if (picture)
    try {
      const jpg = await sharp(picture.data)
        .resize(320, 320, { fit: "inside" })
        .jpeg({ quality: 75 })
        .toBuffer();
      artwork = "data:image/jpeg;base64," + jpg.toString("base64");
    } catch {
      console.warn("Unreadable cover", key);
    }
  return {
    durationMs: Math.round((format.duration || 0) * 1000),
    ...(await enrich(key, {
      title: common.title?.trim(),
      artist: common.artist?.trim(),
      album: common.album?.trim(),
      artwork,
    })),
  };
});
const knownKeys = new Set(old?.tracks.map((track) => track.key) ?? []);
if (submittedBy)
  for (const track of library.tracks)
    if (!knownKeys.has(track.key)) track.recommendedBy = submittedBy;
library.version = createHash("sha256").update(JSON.stringify(library.tracks)).digest("hex");
library.contributors = contributors(library);
const pageFile = new URL("../frontend/app/page.tsx", import.meta.url);
const pageSource = await readFile(pageFile, "utf8");
const contributorBlock = `// BEGIN library:sync contributors\nconst contributorNames = ${JSON.stringify(library.contributors)} as const;\n// END library:sync contributors`;
const updatedPage = pageSource.replace(
  /\/\/ BEGIN library:sync contributors[\s\S]*?\/\/ END library:sync contributors/,
  contributorBlock,
);
if (updatedPage === pageSource && !pageSource.includes(contributorBlock))
  throw Error("Could not find the synced contributor block in frontend/app/page.tsx");
await writeFile(pageFile, updatedPage);
if (
  old?.version !== library.version ||
  JSON.stringify(old?.contributors || []) !== JSON.stringify(library.contributors)
) {
  await client.send(
    new PutObjectCommand({
      Bucket,
      Key,
      ContentType: "application/json",
      Body: JSON.stringify(library),
      ...(etag ? { IfMatch: etag } : { IfNoneMatch: "*" }),
    }),
  );
  console.log("Published", library.version);
} else console.log("Already current");
console.log(library.tracks.length, "tracks");
