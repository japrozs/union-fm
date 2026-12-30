import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Package just the admin secret. Never upload R2 keys or unrelated local settings.
const ADMIN_SECRET = process.env.ADMIN_SECRET;
if (!ADMIN_SECRET || !/^[A-Za-z0-9+/]{22}==\.[A-Za-z0-9+/]{43}=\.[A-Za-z0-9+/]{43}=$/.test(ADMIN_SECRET))
  throw new Error("Set ADMIN_SECRET using scripts/admin-secret.ts before deploying.");
const directory = mkdtempSync(join(tmpdir(), "union-fm-"));
const file = join(directory, "secrets.json");
try {
  writeFileSync(file, JSON.stringify({ ADMIN_SECRET }), { mode: 0o600 });
  const args = ["deploy", "--secrets-file", file];
  if (process.argv.includes("--dry-run")) args.push("--dry-run");
  const result = spawnSync("wrangler", args, { stdio: "inherit" });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  unlinkSync(file);
  rmdirSync(directory);
}
