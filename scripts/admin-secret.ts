import { randomBytes, pbkdf2Sync, createHmac } from "node:crypto";
import { readFileSync } from "node:fs";

const password = readFileSync(0, "utf8").replace(/\r?\n$/, "");
if (!password || password.length > 256) throw Error("Expected 1–256 characters on stdin");
const salt = randomBytes(16);
const key = randomBytes(32);
const derived = pbkdf2Sync(password, salt, 100000, 32, "sha256");
const verifier = createHmac("sha256", key).update(derived).digest();
console.log([salt, verifier, key].map(b => b.toString("base64")).join("."));
