import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const revision = "06d028e8dfd2412ddc17ac2557e14c5d78919309";
const digest = "0a44725e97ff6fea4523056154a86d213cb0bbd478fca09dc0b662b2e5924c35";
const patch = fileURLToPath(new URL("../patches/media-bar.patch", import.meta.url));
const [target, option] = process.argv.slice(2);
if (!target || (option && option !== "--check") || process.argv.length > 4) {
  throw new Error("Usage: node tools/apply.mjs /path/to/silo-server [--check]");
}
function git(...args) {
  return execFileSync("git", ["-C", target, ...args], { encoding: "utf8" }).trim();
}
if (createHash("sha256").update(readFileSync(patch)).digest("hex") !== digest) {
  throw new Error("Patch checksum mismatch");
}
if (git("rev-parse", "--show-prefix") || git("rev-parse", "HEAD") !== revision) {
  throw new Error("Use the Silo repository root at " + revision);
}
if (git("status", "--porcelain")) {
  throw new Error("Use a clean checkout without other changes or untracked files");
}
git("apply", "--whitespace=error", "--check", patch);
if (option === "--check") {
  console.log("Media Bar v3 can be applied");
} else {
  git("apply", "--whitespace=error", patch);
  console.log("Applied Media Bar v3. Rebuild Silo to embed the new web client.");
}
