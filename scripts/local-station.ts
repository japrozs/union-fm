import { createServer } from "node:http";
import { Readable } from "node:stream";
import { parseEnv } from "node:util";
import { existsSync, readFileSync } from "node:fs";
import { HeadObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import type { R2Bucket, R2GetOptions } from "@cloudflare/workers-types";
import worker from "../worker/index.ts";

const local = existsSync(".env.local") ? parseEnv(readFileSync(".env.local", "utf8")) : {};
const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY } = local;
const api = "http://127.0.0.1:8788";

// Run the actual Worker routes against an S3 adapter with playlist-only writes on loopback.
const server = createServer();
if (R2_ACCOUNT_ID && R2_ACCESS_KEY_ID && R2_SECRET_ACCESS_KEY) {
  if (!/^[a-f0-9]{32}$/i.test(R2_ACCOUNT_ID)) throw Error("Invalid R2 account ID");
  const client = new S3Client({
    region: "auto",
    endpoint: "https://" + R2_ACCOUNT_ID + ".r2.cloudflarestorage.com",
    credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY },
  });
  const bucket = {
    async put(Key: string, Body: string, options: { onlyIf: { etagMatches?: string } }) {
      if (Key !== "playlist.json" && Key !== "library.json") throw Error("Unsupported local write");
      const tag = options.onlyIf.etagMatches;
      try {
        const file = await client.send(new PutObjectCommand({
          Bucket: "union-fm", Key, Body, ContentType: "application/json",
          ...(tag ? { IfMatch: '"' + tag + '"' } : { IfNoneMatch: "*" }),
        }));
        return { etag: file.ETag?.replaceAll('"', "") };
      } catch (error) {
        if ((error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 412) return null;
        throw error;
      }
    },
    async head(Key: string) {
      const file = await client.send(new HeadObjectCommand({ Bucket: "union-fm", Key }));
      return { size: file.ContentLength, etag: file.ETag?.replaceAll('"', "") };
    },
    async get(Key: string, options?: R2GetOptions) {
      const range = options?.range;
      const offset = range && "offset" in range ? range.offset ?? 0 : 0;
      const length = range && "length" in range ? range.length : undefined;
      const condition = options?.onlyIf;
      const tag = condition && "etagMatches" in condition ? condition.etagMatches : undefined;
      const file = await client.send(new GetObjectCommand({
        Bucket: "union-fm", Key,
        IfMatch: tag ? '"' + tag + '"' : undefined,
        Range: range ? 'bytes=' + offset + '-' + (length ? offset + length - 1 : '') : undefined,
      })).catch(error => {
        if (Key === "playlist.json" && error.$metadata?.httpStatusCode === 404) return null;
        throw error;
      });
      if (!file) return null;
      const body = file.Body!;
      if (Key === "library.json" || Key === "playlist.json") return { etag: file.ETag?.replaceAll('"', ""), json: async () => JSON.parse(await body.transformToString()) };
      return {
        size: Number(file.ContentRange?.split("/")[1] ?? file.ContentLength),
        body: body.transformToWebStream(),
      };
    },
  };
  // All loopback requests share a single quota per category.
  function localLimit(max: number) {
    let reset = 0, count = 0;
    return {
      async limit() {
        if (Date.now() >= reset) {
          reset = Date.now() + 60000;
          count = 0;
        }
        return { success: ++count <= max };
      },
    };
  }
  const env = {
    MUSIC_BUCKET: bucket as unknown as R2Bucket,
    ADMIN_SECRET: process.env.ADMIN_SECRET || (existsSync(".dev.vars") ? parseEnv(readFileSync(".dev.vars", "utf8")).ADMIN_SECRET : undefined),
    LOGIN_LIMIT: localLimit(5),
    API_LIMIT: localLimit(60),
    AUDIO_LIMIT: localLimit(180),
  };
  server.on("request", async (req, res) => {
    if (req.headers.host !== "127.0.0.1:8788") return void res.writeHead(403).end();
    try {
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 1024 * 1024) return void res.writeHead(413).end();
        chunks.push(chunk);
      }
      const response = await worker.fetch(new Request(api + (req.url || "/"), {
        body: chunks.length ? Buffer.concat(chunks) : undefined,
        method: req.method, headers: new Headers(req.headers as Record<string, string>),
      }), env);
      res.writeHead(response.status, Object.fromEntries(response.headers));
      if (!response.body) return void res.end();
      const stream = Readable.fromWeb(response.body as import("node:stream/web").ReadableStream);
      res.on("close", () => stream.destroy());
      stream.on("error", () => res.destroy()).pipe(res);
    } catch {
      res.writeHead(500).end();
    }
  });
  server.listen(8788, "127.0.0.1");
  console.log("Local station using union-fm R2 at", api);
}
