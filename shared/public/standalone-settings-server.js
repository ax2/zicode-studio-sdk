// Only loaded by the loopback host. Never bundle profile data in a web build.
import { createHash } from "node:crypto";
import { lstat, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

const apps = ["blog", "browser", "mail", "notes", "tools", "visual-assets"];
const themes = ["night", "dawn", "midnight", "clean", "terracotta", "sage"];
const label = value => typeof value === "string" && value.length > 0 && value.length <= 256 && Array.from(value).every(c => c.charCodeAt(0) >= 32);
const ref = x => label(x?.provider) && label(x?.modelId) ? { provider: x.provider, modelId: x.modelId } : null;

async function json(path) {
  const file = await lstat(path);
  if (!file.isFile() || file.nlink !== 1 || file.size > 4 * 1024 * 1024) throw Error("invalid_snapshot");
  return JSON.parse(await readFile(path, "utf8"));
}

async function snapshotSettings(app, root = process.env.ZICODE_STUDIO_SETTINGS_ROOT || join(homedir(), ".zicode"),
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
    const models = catalog.models.map(m => publicModel(m));
    for (const m of catalog.blogImage?.models ?? []) models.push(publicModel(m, true));
    const imageSelection = app === "blog" ? ref(catalog.blogImage?.selection) : null;
    return { ...settings, status:"shared", defaultModel:ref(catalog.effective), selection, imageSelection, models };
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
    const prefs = req.url === "/__studio/model-preferences";
    if (!prefs && req.url !== "/__studio/settings") return next();
    const { localAddress, remoteAddress, localPort } = req.socket;
    const host = req.headers.host;
    res.setHeader("Cache-Control", "no-store");
    if (req.method !== "POST" || localAddress !== "127.0.0.1" || remoteAddress !== "127.0.0.1" ||
        !["127.0.0.1:" + localPort, "localhost:" + localPort].includes(host) ||
        req.headers.origin !== "http://" + host || req.headers["x-studio-settings"] !== "1" ||
        (req.headers["sec-fetch-site"] && req.headers["sec-fetch-site"] !== "same-origin") ||
        req.headers["transfer-encoding"] || (!prefs && Number(req.headers["content-length"] ?? 0) !== 0)) {
      return res.writeHead(403).end();
    }
    try {
      const settings = prefs ? await preferenceCommand(req, app) : await readStudioSettings(app);
      res.writeHead(200, { "Content-Type": "application/json", "X-Content-Type-Options": "nosniff" });
      res.end(JSON.stringify(settings));
    } catch { res.writeHead(503).end(); }
  };
}


import { randomUUID } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync, renameSync, unlinkSync, openSync, closeSync } from "node:fs";

export const modelKinds = ["text", "image", "video", "multimodal", "embedding", "audio", "rerank"];
const digest = obj => createHash("sha256").update(JSON.stringify(obj)).digest("hex");
const same = (a,b) => a && b && a.provider === b.provider && a.modelId === b.modelId;
const validName = x => label(x) && x.trim() === x && x.length <= 64;
const fail = () => { throw Error("module_model_config_invalid"); };
function documentAt(path, initial) {
  try {
    const info = lstatSync(path);
    if (!info.isFile() || info.nlink !== 1 || info.size > 1024 * 1024) fail();
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return initial;
    throw error;
  }
}
function update(path, initial, expected, change) {
  const lock = path + ".lock", tmp = path + "." + randomUUID() + ".tmp";
  const fd = openSync(lock, "wx", 0o600);
  try {
    const state = documentAt(path, initial);
    if (digest(state) !== expected) throw Error("module_model_config_changed");
    const next = change(state);
    const data = JSON.stringify(next);
    if (Buffer.byteLength(data) > 1024 * 1024) fail();
    writeFileSync(tmp, data, { flag: "wx", mode: 0o600 });
    renameSync(tmp, path);
  } finally {
    closeSync(fd);
    unlinkSync(lock);
    if (existsSync(tmp)) unlinkSync(tmp);
  }
}
function cleanAlias(item) {
  if (!ref(item) || !validName(item.alias) || !modelKinds.includes(item.kind)) fail();
  return { ...ref(item), alias: item.alias, kind: item.kind, primary: item.primary === true };
}
function validAliases(list) {
  const names = new Set(), ids = new Set(), defaults = new Set();
  return list.map(cleanAlias).map(item => {
    const name = item.alias.normalize("NFKC").toLowerCase();
    const key = JSON.stringify(ref(item));
    if (names.has(name) || ids.has(key) || (item.primary && defaults.has(item.kind))) fail();
    names.add(name); ids.add(key);
    if (item.primary) defaults.add(item.kind);
    return item;
  });
}
export function aliasDirectory(root, change) {
  const path = join(root, "studio-model-aliases.json");
  if (change) update(path, [], change.revision, () => validAliases(change.entries));
  const data = documentAt(path, []);
  return { entries: validAliases(data), revision: digest(data) };
}
export function describeModels(models, entries, image = false) {
  return models.map(model => {
    const row = entries.find(entry => same(entry, model));
    const kind = row?.kind ?? (image ? "image" : model.supportsImages ? "multimodal" : "text");
    return { ...model, kind, alias: row?.alias, primary: row?.primary === true,
      name: row?.alias || model.name };
  });
}
function cleanLocal(value) {
  if (!validName(value?.alias) || !label(value.modelId) || !label(value.endpoint)) fail();
  const url = new URL(value.endpoint);
  if (url.username || url.password || url.search || url.hash ||
      !(url.protocol === "https:" || (url.protocol === "http:" && ["127.0.0.1","[::1]","localhost"].includes(url.hostname)))) fail();
  return { alias: value.alias, modelId: value.modelId, endpoint: url.href.replace(/\/+$/, "") };
}
function cleanChoice(value) {
  switch(value?.mode) {
    case "studio": if (!ref(value)) fail(); return { mode: "studio", ...ref(value) };
    case "default": return { mode: "default" };
    case "local": return { mode: "local", ...cleanLocal(value) };
    case "vector": return { mode: "vector" };
    default: fail();
  }
}
function cleanDocument(doc) {
  const values = {};
  for (const [kind, selection] of Object.entries(doc)) {
    if (!modelKinds.includes(kind) || (selection?.mode === "vector" && kind !== "image")) fail();
    values[kind] = cleanChoice(selection);
  }
  return values;
}
export function appPreferences(root, app, change) {
  if (!apps.includes(app)) fail();
  const path = join(root, "app-models-" + app + ".json");
  if (change) {
    if (!modelKinds.includes(change.kind)) fail();
    mkdirSync(root, { recursive:true, mode:0o700 });
    update(path, {}, change.revision, state => cleanDocument({ ...state, [change.kind]: change.choice }));
  }
  const choices = cleanDocument(documentAt(path, {}));
  return { choices, revision: digest(choices) };
}
export function resolveModel(kind, models, choice, fallback, legacy) {
  const typed = models.filter(m => m.kind === kind || (kind === "text" && m.kind === "multimodal"));
  const pinned = choice?.mode === "studio" ? choice : !choice ? legacy : null;
  if (choice?.mode === "vector") return null;
  if (choice?.mode === "local") {
    const local = cleanLocal(choice);
    return { provider: "app-local", modelId: local.modelId, name: local.alias + " · " + new URL(local.endpoint).host, alias: local.alias, kind,
      supportsImages: false, fingerprint: digest([kind, local]) };
  }
  if (pinned) return typed.find(m => same(m, pinned)) || null;
  return typed.find(m => m.kind === kind && m.primary) ?? typed.find(m => same(m, fallback)) ?? null;
}

// Session credentials never enter a snapshot or the preferences document.
const sessionKeys = new Map();
function locationFor(root, scene) {
  return join(root || process.env.ZICODE_STUDIO_SETTINGS_ROOT || join(homedir(), ".zicode"),
    "scenes", createHash("sha256").update(scene).digest("hex").slice(0, 32), "agent");
}
function publicModel(value, image = false) {
  const id = ref(value);
  if (!id || !label(value.name) || !/^[a-f0-9]{64}$/.test(value.fingerprint)) fail();
  return { ...id, name: value.name, supportsImages: value.supportsImages === true, fingerprint: value.fingerprint,
    kind: modelKinds.includes(value.kind) ? value.kind : image ? "image" : value.supportsImages ? "multimodal" : "text",
    alias: validName(value.alias) ? value.alias : undefined, primary: value.primary === true };
}
export async function readStudioSettings(app, root, scene = process.env.ZICODE_STUDIO_SCENE || "programming") {
  const settings = await snapshotSettings(app, root, scene);
  const dir = locationFor(root, scene);
  let preferences;
  try { preferences = appPreferences(dir, app); }
  catch { return { ...settings, status: "models-unavailable", effective: null, invalidPreferences: true }; }
  const models = settings.models ?? [];
  const resolved = {};
  for (const kind of modelKinds) {
    const old = kind === "text" ? settings.selection : kind === "image" ? settings.imageSelection : null;
    resolved[kind] = resolveModel(kind, models, preferences.choices[kind], kind === "text" ? settings.defaultModel : null, old);
  }
  return { ...settings, models, preferences, resolved, effective: resolved.text };
}
export async function localCompletion(choice, kind, params, key = "") {
  const local = cleanLocal(choice);
  const model = resolveModel(kind, [], choice);
  if (choice.mode !== "local" || !["text","image","multimodal","embedding"].includes(kind) ||
      params.confirmed !== true || params.expectedModelFingerprint !== model.fingerprint ||
      typeof params.prompt !== "string" || !params.prompt.trim() || params.prompt.length > (kind === "image" ? 4000 : 65536) ||
      params.image !== undefined || typeof key !== "string" || key.length > 8192 || /[\r\n]/.test(key)) fail();
  const image = kind === "image", vector = kind === "embedding";
  const body = { model: local.modelId, ...(image ? { prompt: params.prompt, n: 1, response_format:"b64_json" }
    : vector ? { input:params.prompt } : { messages: [{role:"user", content:params.prompt}] }) };
  const url = local.endpoint + (image ? "/images/generations" : vector ? "/embeddings" : "/chat/completions");
  const timeout = AbortSignal.timeout(90000);
  const response = await fetch(url, { method:"POST", redirect:"error", signal:params.signal ? AbortSignal.any([timeout,params.signal]) : timeout,
    headers: { "Content-Type":"application/json", ...(key && { Authorization: "Bearer " + key }) }, body:JSON.stringify(body) });
  if (!response.ok || !response.body) { await response.body?.cancel(); fail(); }
  const chunks = [];
  let total = 0;
  for await (const chunk of response.body) {
    total += chunk.length;
    if (total > (image ? 12 : 2) * 1024 * 1024) fail();
    chunks.push(chunk);
  }
  const result = JSON.parse(Buffer.concat(chunks));
  let text = result.choices?.[0]?.message?.content;
  if (image) {
    const encoded = result.data?.[0]?.b64_json;
    if (typeof encoded !== "string" || !encoded.startsWith("iVBORw0KGgo") || Buffer.from(encoded,"base64").toString("base64") !== encoded) fail();
    text = "data:image/png;base64," + encoded;
  } else if (vector) {
    const v = result.data?.[0]?.embedding;
    if (!Array.isArray(v) || !v.length || !v.every(Number.isFinite)) fail();
    text = JSON.stringify(v);
  }
  if (typeof text !== "string" || !text.trim()) fail();
  return { text, model, inherited:false, usage:{} };
}
export async function requestAppModel(app, kind, params, root, scene = process.env.ZICODE_STUDIO_SCENE || "programming") {
  const dir = locationFor(root, scene);
  const prefs = appPreferences(dir, app);
  if (prefs.revision !== params.expectedRevision || !modelKinds.includes(kind)) fail();
  if (prefs.choices[kind]?.mode !== "local") {
    const current=await readStudioSettings(app,root,scene);
    const model = current.resolved?.[kind];
    if (!model || current.preferences.revision !== prefs.revision ||
        (kind !== "text" && !(kind === "image" && ["blog","visual-assets"].includes(app)))) fail();
    const result = await askDesktop(dir, scene, app, model, params, kind);
    if (appPreferences(dir, app).revision !== prefs.revision) fail();
    return result;
  }
  const slot = digest([dir, app, kind, params.expectedModelFingerprint]);
  const reply = await localCompletion(prefs.choices[kind], kind, params, sessionKeys.get(slot));
  if (appPreferences(dir, app).revision !== prefs.revision) fail();
  return reply;
}

import { createConnection } from "node:net";

// The desktop must independently verify the caller's scene, live model and
// one-shot user approval. Do not retry a potentially billed request.
async function askDesktop(dir, scene, app, model, params, kind) {
  if (process.platform !== "win32" || !apps.includes(app) ||
      typeof params.prompt !== "string" || !params.prompt.trim() || params.prompt.length > 4000 ||
      params.image !== undefined || params.confirmed !== true || params.expectedModelFingerprint !== model.fingerprint) fail();
  const raster = kind === "image";
  const writing = !raster && params.prompt.startsWith("Write a blog draft in Markdown.");
  if (app === "blog" && !raster && !writing &&
      !params.prompt.startsWith("Return only JSON for an original 1600x900 editorial vector illustration.")) fail();
  const intent = app === "blog" ? { raster, writing } : { app, ...(raster && { raster }) };
  const peer = await json(join(dir,"..","blog-art-v1.json"));
  if ((app === "visual-assets" && raster && peer.visualImageV1 !== true) ||
      (app !== "blog" && peer.appTextV1 !== true) || peer.scene !== scene ||
      ![peer.id,peer.proof,peer.client].every(s=>typeof s==="string" && /^[0-9a-f-]{36}$/.test(s))) fail();
  return new Promise((resolve,reject)=>{
    const socket=createConnection("\\\\.\\pipe\\zicode-blog-art-"+peer.id);
    const stop=()=>{ socket.destroy();reject(Error("module_model_unavailable")); };
    let sent=false,buffer="";
    socket.setTimeout(4000,stop);
    socket.once("error",stop).once("close",stop);
    socket.setEncoding("utf8").on("data",chunk=>{
      buffer+=chunk;
      if(buffer.length>(sent ? (raster ? 12 * 1024 * 1024 : 262144) : 37))return stop();
      if(!buffer.endsWith("\n"))return;
      if(!sent){
        if(buffer!==peer.proof+"\n")return stop();
        buffer="";sent=true;
        socket.setTimeout(155000);
        socket.write(JSON.stringify({client:peer.client,...intent,fingerprint:model.fingerprint,prompt:params.prompt})+"\n");
        return;
      }
      try{
        const reply=JSON.parse(buffer);
        if(!reply.error && typeof reply.text==="string" && reply.text.trim() && (raster ? /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+=*$/.test(reply.text) : reply.text.length<=64000)){
          resolve({text:reply.text,model,inherited:false,usage:{}});
        }
      }catch{ /* discard malformed responses */ }
      stop();
    });
  });
}

async function preferenceCommand(req, app) {
  const length = Number(req.headers["content-length"]);
  if (!Number.isSafeInteger(length) || length < 2 || length > 256 * 1024 || req.headers["content-type"] !== "application/json") fail();
  const parts = [];
  let size = 0;
  for await (const part of req) {
    size += part.length;
    if (size > length) fail();
    parts.push(part);
  }
  if (size !== length) fail();
  const data = JSON.parse(Buffer.concat(parts).toString());
  const scene = process.env.ZICODE_STUDIO_SCENE || "programming";
  const dir = locationFor(null, scene);
  if (data.scene !== scene || !modelKinds.includes(data.kind)) fail();
  if (data.action === "request") return requestAppModel(app, data.kind, data);
  if (data.action !== "save") fail();
  const choice = cleanChoice(data.choice);
  const before = await readStudioSettings(app);
  if (choice.mode === "studio" && !resolveModel(data.kind, before.models, choice)) fail();
  if (data.key && (typeof data.key !== "string" || data.key.length > 8192 || /[\r\n]/.test(data.key))) fail();
  appPreferences(dir, app, data);
  const old = before.resolved?.[data.kind];
  if (old) sessionKeys.delete(digest([dir,app,data.kind,old.fingerprint]));
  if (choice.mode === "local" && data.key) {
    const id = resolveModel(data.kind, [], choice);
    sessionKeys.set(digest([dir,app,data.kind,id.fingerprint]), data.key);
  }
  return readStudioSettings(app);
}

export function studioSettingsPlugin(app) {
  const mount = server => { server.middlewares.use(studioSettingsHandler(app)); };
  return { name: "studio-settings", configureServer: mount, configurePreviewServer: mount };
}
