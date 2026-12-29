import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { once } from "node:events";
import { readStudioSettings, studioSettingsHandler } from "../shared/public/standalone-settings-server.js";

test("local read-only settings are scoped by scene, app and allowed fields", async t => {
  const root = mkdtempSync(join(tmpdir(), "studio-shared-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, "scenes", createHash("sha256").update("programming").digest("hex").slice(0,32));
  mkdirSync(join(dir, "agent"), { recursive: true });
  const write = (path, data) => writeFileSync(join(dir, path), JSON.stringify(data));
  const primary = { provider: "local", modelId: "default" };
  const other = { provider: "other", modelId: "special" };
  const privateFields = { apiKey: "PRIVATE", headers: { authorization: "PRIVATE" }, baseUrl: "PRIVATE" };
  write("agent/settings.json", { defaultProvider: "local", defaultModel: "default", ...privateFields });
  write("agent/module-models.json", { browser: other });
  assert.deepEqual((await readStudioSettings("browser", root)).selection, other);
  assert.deepEqual((await readStudioSettings("mail", root)).defaultModel, primary);
  assert.equal((await readStudioSettings("mail", root, "other")).status, "unavailable");
  const apps = ["blog","browser","mail","notes","tools","visual-assets"];
  const bindings = Object.fromEntries(apps.map(app => [app,{ selection: app === "blog" ? other : null }]));
  const snapshot = { version: 1, scene: "programming", locale: "en", theme: "sage",
    catalog: { ...privateFields, bindings, effective: primary, models: [primary,other].map(x =>
      ({ ...x, ...privateFields, fingerprint: "a".repeat(64), name: x.modelId })) } };
  const put = () => write("standalone-settings.json", snapshot);
  put();
  for (const app of apps) {
    const result = await readStudioSettings(app, root);
    assert.equal(result.effective.modelId, app === "blog" ? "special" : "default");
    assert.equal(result.theme, "sage");
    assert.doesNotMatch(JSON.stringify(result), /PRIVATE|bindings/);
  }
  snapshot.catalog.models.pop();
  put();
  assert.equal((await readStudioSettings("blog", root)).effective, null);
  snapshot.scene = "wrong";
  put();
  assert.equal((await readStudioSettings("mail", root)).status, "unavailable");
  await assert.rejects(readStudioSettings("../", root));
});

test("refuse cross-origin, mismatched host, writes and unsigned reads", async t => {
  const original = process.env.ZICODE_STUDIO_SETTINGS_ROOT;
  process.env.ZICODE_STUDIO_SETTINGS_ROOT = join(tmpdir(), "studio-empty-settings-fixture");
  const server = createServer(studioSettingsHandler("mail")).listen(0,"127.0.0.1");
  t.after(() => {
    server.close();
    if (original === undefined) delete process.env.ZICODE_STUDIO_SETTINGS_ROOT;
    else process.env.ZICODE_STUDIO_SETTINGS_ROOT = original;
  });
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  const url = origin + "/__studio/settings";
  const headers = { origin, "x-studio-settings": "1" };
  const post = (headers, body) => fetch(url, { method: "POST", headers, body });
  assert.equal((await fetch(url)).status,403);
  assert.equal((await post({origin})).status,403);
  assert.equal((await post({...headers,origin:"http://localhost:9999"})).status,403);
  assert.equal((await post(headers,"change")).status,403);
  const response = await post(headers);
  assert.equal(response.headers.get("cache-control"),"no-store");
  assert.equal((await response.json()).status,"unavailable");
});
