/** Only public, read-only information. A reference alone grants no inference capability. */
export type SharedModelRef = { provider: string; modelId: string };
export type SharedModel = SharedModelRef & { name: string; fingerprint: string; supportsImages: boolean };
export interface StandaloneSettings {
  app?: string;
  scene?: string;
  status: "shared" | "references-only" | "unavailable" | "models-unavailable";
  theme?: "night" | "midnight" | "dawn" | "clean" | "terracotta" | "sage";
  locale?: "en" | "zh-CN";
  defaultModel?: SharedModelRef | null;
  selection?: SharedModelRef | null;
  effective?: SharedModel | null;
  models?: SharedModel[];
}

export async function loadStudioSettings(): Promise<StandaloneSettings> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2000);
  try {
    const response = await fetch("/__studio/settings", {
      method: "POST", headers: { "X-Studio-Settings": "1" }, cache: "no-store",
      credentials: "omit", redirect: "error", signal: controller.signal,
    });
    if (response.ok) {
      const data = await response.json();
      if (data && ["shared", "references-only", "models-unavailable"].includes(data.status)) return data;
    }
  } catch { /* Static previews and older standalone hosts can run offline. */ }
  finally { clearTimeout(timeout); }
  return { status: "unavailable" };
}

export function showStudioSettings() {
  const dialog = document.createElement("dialog");
  const zh = document.documentElement.lang !== "en";
  const t = (cn: string, en: string) => zh ? cn : en;
  const title = t("Studio 共享设置", "Studio settings");
  dialog.setAttribute("aria-label", title);
  dialog.style.cssText = "max-width:min(32rem,85vw);max-height:75vh;overflow:auto;overflow-wrap:anywhere;border:1px solid #8886;border-radius:12px;padding:22px;line-height:1.6";
  const heading = document.createElement("strong");
  heading.textContent = title;
  const body = document.createElement("div");
  body.textContent = t("正在读取…", "Loading…");
  const close = document.createElement("button");
  close.type = "button";
  close.textContent = t("关闭", "Close");
  close.onclick = () => dialog.close();
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  dialog.append(heading, body, close);
  document.body.append(dialog);
  dialog.showModal();
  void loadStudioSettings().then(settings => {
    if (!dialog.open) return;
    body.replaceChildren();
    function line(text: string) {
      const p = document.createElement("p");
      p.textContent = text;
      body.append(p);
    }
    const id = (x?: SharedModelRef | null) => x ? x.provider + " / " + x.modelId : "—";
    if (settings.status === "unavailable") {
      line(t("未读取到 Studio 设置，当前沿用独立应用设置。", "Studio settings unavailable. Using standalone preferences."));
      return;
    }
    line([settings.scene, settings.locale, settings.theme].filter(Boolean).join(" · "));
    line(t("默认模型　", "Default model　") + id(settings.defaultModel));
    line(t("本应用　", "App model　") + (settings.selection ? id(settings.selection) : t("跟随默认", "Follow default")));
    if (settings.status === "shared") {
      line(t("当前可用　", "Effective model　") + id(settings.effective));
      const details = document.createElement("details");
      const summary = document.createElement("summary");
      summary.textContent = t("可用模型", "Available models") + " (" + (settings.models?.length || 0) + ")";
      details.append(summary);
      for (const model of settings.models || []) {
        const row = document.createElement("div");
        row.textContent = id(model) + (model.supportsImages ? t(" · 支持图片", " · Images") : "");
        details.append(row);
      }
      body.append(details);
    } else {
      line(t("无法确认模型可用性，请在新版 Studio 中查看模型设置。", "Model availability is unknown. Check the latest Studio desktop settings."));
    }
    line(t("只读。请在 Studio 中修改，刷新应用后生效。", "Read-only. Edit in Studio, then refresh this app."));
  });
}

export function addStudioSettingsButton(parent: Element) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = document.documentElement.lang === "en" ? "Studio settings" : "Studio 设置";
  button.style.cssText = "font:inherit;color:inherit;white-space:nowrap;border:1px solid #8886;border-radius:6px;background:transparent;padding:3px 7px;cursor:pointer";
  button.onclick = showStudioSettings;
  parent.append(button);
  return () => button.remove();
}
