import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { decode, hash, install, validatePin } from "../scripts/studio-sdk.mjs";

export function snapshot(version = "1.0.0", code = "first", extra = {}) {
  const meta = { format: 1, id: "@zicode/studio-sdk", version, contract: "1.0.0", revision: "a".repeat(40) };
  const pkg = { name: meta.id, version, studioContract: meta.contract };
  const files = { "core/index.ts": code, "core/package.json": JSON.stringify(pkg), ...extra };
  const bytes = Buffer.from(JSON.stringify({ ...meta, files }) + "\n");
  return { pin: { ...meta, sha256: hash(bytes) }, bytes };
}

const layout = { "sdk/index.ts": "core/index.ts", "sdk/package.json": "core/package.json" };
function sandbox(t) {
  const root = mkdtempSync(join(tmpdir(), "studio-sdk-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const put = (k, value) => writeFileSync(join(root, k), typeof value === "string" ? value : JSON.stringify(value));
  const read = k => readFileSync(join(root, k), "utf8");
  const pin = release => put("studio-sdk.lock.json", release.pin);
  put("studio-sdk.files.json", layout);
  pin(snapshot());
  return { root, put, read, pin };
}
const offline = () => assert.fail("Unexpected network request");

test("cold install, offline verification, upgrade, cache-only rollback", t => {
  const { root, pin, read } = sandbox(t);
  assert.throws(() => install(root, "verify", offline), /restore/);
  assert.equal(install(root, "restore", () => snapshot().bytes).changed, 2);
  assert.equal(install(root, "restore", offline).changed, 0);
  assert.equal(install(root, "verify", offline).files, 2);
  const patch = snapshot("1.0.1", "second");
  pin(patch);
  assert.equal(install(root, "restore", () => patch.bytes).changed, 2);
  assert.equal(read("sdk/index.ts"), "second");
  pin(snapshot());
  install(root, "restore", offline);
  assert.equal(read("sdk/index.ts"), "first");
});

test("refuses modified destinations before changing the first file", t => {
  const { root, put, read, pin } = sandbox(t);
  install(root, "restore", () => snapshot().bytes);
  put("sdk/package.json", "my notes");
  const patch = snapshot("1.0.1", "second");
  pin(patch);
  assert.throws(() => install(root, "restore", () => patch.bytes), /modified/);
  assert.equal(read("sdk/index.ts"), "first");
  assert.equal(read("sdk/package.json"), "my notes");
  pin(snapshot());
  assert.throws(() => install(root, "verify", offline), /modified/);
});

test("checks both fresh and cached bytes and fails closed", t => {
  const { root, put } = sandbox(t);
  const { pin, bytes } = snapshot();
  assert.throws(() => install(root, "restore", () => Buffer.from("different")), /digest/);
  assert(!existsSync(join(root, "sdk")));
  install(root, "restore", () => bytes);
  put(".cache/studio-sdk/" + pin.sha256 + ".json", "different");
  assert.throws(() => install(root, "restore", offline), /digest/);
});

test("rejects downgraded protocols, wrong revisions, duplicate keys and unstable versions", () => {
  const { pin, bytes } = snapshot();
  for (const delta of [{ format: 2 }, { contract: "2.0.0" }, { id: "other" }, { extra: 1 },
    { version: "1.0.1-rc" }, { version: "01.0.0" }, { version: "2.0.0" }, { version: "1.0.0/.." }]) {
    assert.throws(() => validatePin({ ...pin, ...delta }));
  }
  assert.throws(() => decode({ ...pin, revision: "b".repeat(40) }, bytes), /identity/);
  const bad = Buffer.from(bytes.toString().replace('{"format":1', '{"format":1,"format":1'));
  assert.throws(() => decode({ ...pin, sha256: hash(bad) }, bad), /canonical/);
});

test("archive and consumer reject unreviewed paths and case collisions", t => {
  const { root, put } = sandbox(t);
  for (const file of ["sdk/../../package.json", "sdk/nul.ts", ".github/workflows/build.yml",
    "sdk/Index.ts", "sdk/invalid:stream.js", "sdk/a\\b.ts"]) {
    put("studio-sdk.files.json", { ...layout, [file]: "core/index.ts" });
    assert.throws(() => install(root, "restore", offline), /layout/);
  }
  for (const file of ["shared/public/../evil.js", "shared/public/postinstall.mjs", "shared/public/a.json"]) {
    const bad = snapshot("1.0.0", "first", { [file]: "malformed" });
    assert.throws(() => decode(bad.pin, bad.bytes), /source/);
  }
  put("studio-sdk.files.json", { ...layout, "sdk/other.ts": "shared/public/missing.ts" });
  assert.throws(() => install(root, "restore", () => snapshot().bytes), /Missing/);
  assert(!existsSync(join(root, "sdk")));
});

test("never follows a substituted directory or shared hard link", t => {
  const { root, read, put } = sandbox(t);
  mkdirSync(join(root, "other"));
  symlinkSync(join(root, "other"), join(root, "sdk"), process.platform === "win32" ? "junction" : "dir");
  assert.throws(() => install(root, "restore", () => snapshot().bytes), /directory/);
  assert(!existsSync(join(root, "other/index.ts")));
  put("studio-sdk.files.json", { "public/index.ts": "core/index.ts" });
  mkdirSync(join(root, "public"));
  put("original", "personal");
  linkSync(join(root, "original"), join(root, "public/index.ts"));
  assert.throws(() => install(root, "restore", () => snapshot().bytes), /Unexpected SDK file/);
  assert.equal(read("original"), "personal");
});

test("a tracked duplicate fails even if ignored or byte-identical", t => {
  const { root, put } = sandbox(t);
  const git = (...args) => execFileSync("git", args, { cwd: root, stdio: "pipe" });
  git("init", "--quiet");
  put(".gitignore", "/sdk/index.ts\n/sdk/package.json\n/.cache/\n");
  install(root, "restore", () => snapshot().bytes);
  git("add", "--force", "sdk/index.ts");
  assert.throws(() => install(root, "verify", offline), /tracked/);
});
