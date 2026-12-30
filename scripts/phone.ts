// Add HTTPS to the running Next dev server without restarting the radio.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { connect } from "node:net";
import { createServer } from "node:tls";

const host = "172.16.7.187";
const dir = ".verify/phone";
mkdirSync(dir, { recursive: true, mode: 0o700 });
const key = dir + "/key.pem";
const cert = dir + "/cert.pem";
execFileSync("mkcert", ["-key-file", key, "-cert-file", cert, host], { stdio: "inherit" });

const server = createServer({ key: readFileSync(key), cert: readFileSync(cert) }, phone => {
  const next = connect(3000, "127.0.0.1");
  phone.on("error", () => next.destroy());
  next.on("error", () => phone.destroy());
  phone.on("close", () => next.destroy());
  next.on("close", () => phone.destroy());
  phone.pipe(next).pipe(phone);
});
server.listen(3443, host, () => console.log("Phone preview https://" + host + ":3443/?wake=1"));
