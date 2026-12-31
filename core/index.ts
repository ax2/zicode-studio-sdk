import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";

// The host owns the container. An app owns exactly one movable child and root.
export type Invoke<Request> = <T>(request: Request) => Promise<T>;

/** Optional, app-scoped host service. No credentials or endpoint configuration. */
export type StudioModelRef = Readonly<{ provider: string; modelId: string }>;
export type StudioModel = StudioModelRef & Readonly<{
  name: string;
  alias?: string;
  kind?: "text" | "image" | "video" | "multimodal" | "embedding" | "audio" | "rerank";
  primary?: boolean;
  supportsImages: boolean;
  fingerprint: string;
}>;
export type StudioModelList = Readonly<{
  revision: string;
  models: readonly StudioModel[];
  selection: StudioModelRef | null;
  effective: StudioModel | null;
}>;
export interface StudioModels {
  openSettings(): void;
  readonly imageV1?: StudioModels;
  load(): Promise<StudioModelList>;
  /** A null selection follows the Studio default for this scene. */
  select(selection: StudioModelRef | null, revision: string): Promise<StudioModelList>;
  /** Call after the user reviews the destination and content and chooses Send. */
  request(input: {
    prompt: string;
    revision: string;
    fingerprint: string;
    confirmed: true;
    signal?: AbortSignal;
  }): Promise<{
    text: string;
    model: StudioModel;
    inherited: boolean;
    usage: Partial<Record<"input" | "output" | "totalTokens", number>>;
  }>;
}

export function createStudioApp(command: string, view: () => ReactNode) {
  let root: Root | undefined;
  let mount: HTMLElement | undefined;
  function render() {
    if (root) root.render(view());
  }
  return {
    renderContent(container: HTMLElement) {
      if (!mount) {
        mount = document.createElement("div");
        mount.className = "plugin-app-mount";
        root = createRoot(mount);
      }
      if (mount.parentNode !== container) container.append(mount);
      render();
    },
    handlesCommand: (id: string) => id === command,
    executeCommand() {},
    deactivate() {},
    async refresh() { render(); },
    async setTarget() { render(); },
    destroy() {
      // Unmount effects can synchronously open a new view on the same app.
      const oldRoot = root;
      const oldMount = mount;
      root = undefined;
      mount = undefined;
      try {
        oldRoot?.unmount();
      } finally {
        oldMount?.remove();
      }
    },
  };
}
