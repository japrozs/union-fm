import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";

const local = existsSync(".env.local") ? parseEnv(readFileSync(".env.local", "utf8")) : {};
const publicLocal = Object.fromEntries(
	Object.entries(local).filter(([key]) => key.startsWith("NEXT_PUBLIC_")),
);
const build = spawn("next", ["build", "frontend", "--webpack"], {
	stdio: "inherit",
	env: { ...publicLocal, ...process.env },
});

build.on("exit", (code) => {
	process.exitCode = code ?? 0;
});
