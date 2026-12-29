// Only loaded by the loopback host. Never bundle profile data in a web build.
import { createHash } from "node:crypto";
import { lstat, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

const apps = ["blog", "browser", "mail", "notes", "tools", "visual-assets"];
const themes = ["night", "dawn", "midnight", "clean", "terracotta", "sage"];
const label = value => typeof value === "string" && value.length > 0 && value.length <= 256 && !/[\x00-\x1f]/.test(value);
const ref = x => label(x?.provider) && label(x?.modelId) ? { provider: x.provider, modelId: x.modelId } : null;

async function json(path) {
  const file = await lstat(path);
  if (!file.isFile() || file.nlink !== 1 || file.size > 4 * 1024 * 1024) throw Error("invalid_snapshot");
  return JSON.parse(await readFile(path, "utf8"));
}

export async function readStudioSettings(app, root = process.env.ZICODE_STUDIO_SETTINGS_ROOT || join(homedir(), ".zicode"),
  scene = process.env.ZICODE_STUDIO_SCENE || "programming") {
  if (!apps.includes(app) || !label(scene)) throw Error("invalid_scope");
  const key = createHash("sha256").update(scene).digest("hex").slice(0, 32);
  const dir = join(root, "scenes", key);
  const base = { app, scene };
  try {
    const snapshot = await json(join(dir, "standalone-settings.json"));
    if (snapshot.version !== 1 || snapshot.scene !== scene || !themes.includes(snapshot.theme) ||
        !["en", "zh-CN"].includes(snapshot.locale)) throw Error("invalid_snapshot");
    const settings = { ...base, theme: snapshot.theme, locale: snapshot.locale };
    const catalog = snapshot.catalog;
    if (!catalog) return { ...settings, status: "models-unavailable" };
    const binding = catalog.bindings[app];
    const selection = ref(binding.selection);
    if (binding.selection !== null && !selection) throw Error("invalid_selection");
    const models = catalog.models.map(model => {
      const id = ref(model);
      if (!id || !label(model.name) || !/^[a-f0-9]{64}$/.test(model.fingerprint)) throw Error("invalid_model");
      return { ...id, name: model.name, supportsImages: model.supportsImages === true, fingerprint: model.fingerprint };
    });
    const defaultModel = ref(catalog.effective);
    const wanted = selection ?? defaultModel;
    const effective = models.find(m => m.provider === wanted?.provider && m.modelId === wanted?.modelId) ?? null;
    return { ...settings, status: "shared", defaultModel, selection, effective, models };
  } catch (e) {
    if (e.code !== "ENOENT") return { ...base, status: "unavailable" };
  }
  // Old desktops have no public snapshot. Only project saved references.
  // Never infer availability, read auth.json/models.json or run a provider.
  try {
    const agent = join(dir, "agent");
    const prefs = await json(join(agent, "settings.json"));
    const defaultModel = ref({ provider: prefs.defaultProvider, modelId: prefs.defaultModel });
    const file = app === "browser" ? "module-models.json" : "module-models-" + app + ".json";
    const route = await json(join(agent, file)).catch(e => {
      if (e.code !== "ENOENT") throw e;
      return null;
    });
    return { ...base, status: "references-only", defaultModel, selection: ref(route?.[app]) };
  } catch {
    return { ...base, status: "unavailable" };
  }
}

export function studioSettingsHandler(app) {
  return async (req, res, next) => {
    if (req.url !== "/__studio/settings") return next();
    const { localAddress, remoteAddress, localPort } = req.socket;
    const host = req.headers.host;
    res.setHeader("Cache-Control", "no-store");
    if (req.method !== "POST" || localAddress !== "127.0.0.1" || remoteAddress !== "127.0.0.1" ||
        !["127.0.0.1:" + localPort, "localhost:" + localPort].includes(host) ||
        req.headers.origin !== "http://" + host || req.headers["x-studio-settings"] !== "1" ||
        (req.headers["sec-fetch-site"] && req.headers["sec-fetch-site"] !== "same-origin") ||
        req.headers["transfer-encoding"] || Number(req.headers["content-length"] ?? 0) !== 0) {
      return res.writeHead(403).end();
    }
    try {
      const settings = await readStudioSettings(app);
      res.writeHead(200, { "Content-Type": "application/json", "X-Content-Type-Options": "nosniff" });
      res.end(JSON.stringify(settings));
    } catch { res.writeHead(503).end(); }
  };
}

export function studioSettingsPlugin(app) {
  const mount = server => { server.middlewares.use(studioSettingsHandler(app)); };
  return { name: "studio-settings", configureServer: mount, configurePreviewServer: mount };
}
