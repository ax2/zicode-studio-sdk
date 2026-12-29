import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { posix } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { decode, hash } from "./studio-sdk.mjs";

process.chdir(fileURLToPath(new URL("../", import.meta.url)));
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const read = path => readFileSync(path, "utf8").replaceAll("\r\n", "\n");
const { name: id, version, studioContract: contract, peerDependencies } = JSON.parse(read("package.json"));
const revision = git("rev-parse", "HEAD");
if (process.env.GITHUB_REF_TYPE === "tag") {
  assert.equal(process.env.GITHUB_SHA, revision, "Unexpected release commit");
  assert.equal(process.env.GITHUB_REF_NAME, "v" + version, "Stable tag and SDK version must agree");
  const ref = "refs/tags/v" + version;
  assert.equal(git("cat-file", "-t", ref), "commit", "Consumers require a lightweight SDK tag");
  assert.equal(git("rev-parse", ref), revision, "SDK tag must point directly at HEAD");
  assert.equal(git("status", "--porcelain"), "", "Release requires a clean checkout");
}

function sources(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = posix.join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    assert(entry.isFile() && !/\.test\./.test(path), "Unexpected source " + path);
    return path;
  });
}
const paths = [...sources("core"), ...sources("shared")].sort();
if (process.env.GITHUB_REF_TYPE === "tag") {
  assert.deepEqual(git("ls-files", "--", "core/", "shared/").split("\n").sort(), paths);
}

// Build each module, including those loaded only by a host. The following
// imports are provided by the host, never packaged samples or user data.
const server = "shared/public/standalone-settings-server.js";
await build({ entryPoints: [server], write: false, platform: "node", format: "esm", bundle: true });
await build({
  entryPoints: paths.filter(p => p !== server && !p.endsWith(".d.ts")), write: false, bundle: true,
  outdir: "dist/checked", format: "esm", platform: "browser", jsx: "automatic",
  external: ["react", "react-dom", "i18n", "./shared/public/locales/zh-CN/index.js",
    "./shared/public/vendor/remend.js", "./shared/public/native/react/tool-center.js"],
});
const meta = { format: 1, id, version, contract, revision };
const files = Object.fromEntries([...paths, "core/package.json"].sort().map(path => [path, path === "core/package.json"
  ? JSON.stringify({ name: id, version, studioContract: contract, private: true, type: "module", exports: "./index.ts", peerDependencies }, null, 2) + "\n"
  : read(path)]));
const bytes = Buffer.from(JSON.stringify({ ...meta, files }) + "\n");
const lock = { ...meta, sha256: hash(bytes) };
decode(lock, bytes);
mkdirSync("dist", { recursive: true });
writeFileSync("dist/studio-sdk.json", bytes);
writeFileSync("dist/studio-sdk.lock.json", JSON.stringify(lock, null, 2) + "\n");
console.log(version, revision, Object.keys(files).length, "SDK files", lock.sha256);
