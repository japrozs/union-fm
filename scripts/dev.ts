import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";

const local = existsSync(".env.local") ? parseEnv(readFileSync(".env.local", "utf8")) : {};
const publicLocal = Object.fromEntries(
  Object.entries(local).filter(([key]) => key.startsWith("NEXT_PUBLIC_")),
);
const useLocal = !process.env.NEXT_PUBLIC_STATION_API &&
  local.R2_ACCOUNT_ID && local.R2_ACCESS_KEY_ID && local.R2_SECRET_ACCESS_KEY;

// Next reloads frontend changes. Watch the Worker separately so both stay in sync.
const station = useLocal ? spawn(process.execPath, [
  "--watch", "scripts/local-station.ts",
], { stdio: "inherit" }) : undefined;

const frontend = spawn("next", ["dev", "frontend", "--webpack", ...process.argv.slice(2)], {
  stdio: "inherit",
  env: {
    ...publicLocal,
    ...process.env,
    ...(station ? { NEXT_PUBLIC_STATION_API: "http://127.0.0.1:8788" } : {}),
  },
});

frontend.on("exit", code => {
  station?.kill();
  process.exitCode = code ?? 0;
});
station?.on("exit", code => {
  if (code) frontend.kill();
});
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    station?.kill(signal);
    frontend.kill(signal);
  });
}
