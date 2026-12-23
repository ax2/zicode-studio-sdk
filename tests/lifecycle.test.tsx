import { act, useEffect, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStudioApp } from "../core";
import { isImeComposing } from "../shared/frontend/src/shared/ime";
import { wrapMarkdownSelection } from "../shared/frontend/src/shared/markdownFormatting";
import { matchesSearchQuery } from "../shared/frontend/src/shared/catalog-search";
import { resourceSaveProfile, savedResourceLimit, IMAGE_METADATA_OUTPUT, IMAGE_METADATA_SAVE, LEGACY_RESOURCE_SAVE } from "../shared/public/native/plugins/resource-save-policy.js";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks(); });

describe("first-party host contract", () => {
  it("moves one root, preserves view state across refresh and target changes, then releases the view", async () => {
    const [a, b] = [document.createElement("main"), document.createElement("aside")];
    a.append("host");
    document.body.append(a, b);
    const unmount = vi.fn();
    function Editor({ label }: { label: string }) {
      const [count, setCount] = useState(0);
      useEffect(() => () => { unmount(); }, []);
      return <button onClick={() => setCount(n => n + 1)}>{label} {count}</button>;
    }
    let label = "English";
    const app = createStudioApp("example.open", () => <Editor label={label} />);
    expect(app.handlesCommand("example.open")).toBe(true);
    expect(app.handlesCommand("other.open")).toBe(false);
    await app.refresh();
    await act(async () => app.renderContent(a));
    const button = a.querySelector("button")!;
    act(() => button.click());
    label = "中文";
    await act(async () => app.refresh());
    expect(button.textContent).toBe("中文 1");
    await act(async () => app.renderContent(b));
    await act(async () => app.setTarget());
    app.deactivate();
    expect(a.textContent).toBe("host");
    expect(b.querySelector("button")).toBe(button);
    expect(b.querySelectorAll(".plugin-app-mount")).toHaveLength(1);
    expect(unmount).not.toHaveBeenCalled();
    act(() => { app.destroy(); app.destroy(); });
    expect(unmount).toHaveBeenCalledTimes(1);
    expect(b.childNodes).toHaveLength(0);
    await act(async () => app.renderContent(a));
    expect(a.querySelector("button")?.textContent).toBe("中文 0");
    act(() => app.destroy());
    expect(a.textContent).toBe("host");
  });

  it("keeps the replacement mounted when an effect reopens the app during disposal", async () => {
    const before = document.createElement("main"), after = document.createElement("aside");
    document.body.append(before, after);
    let label = "first";
    function Original() {
      useEffect(() => () => app.renderContent(after), []);
      return <span>original</span>;
    }
    const app = createStudioApp("reopen", () => label === "first" ? <Original /> : <b>{label}</b>);
    await act(async () => app.renderContent(before));
    expect(before.textContent).toBe("original");
    label = "reopened";
    await act(async () => app.destroy());
    expect(before.childNodes).toHaveLength(0);
    expect(after.textContent).toBe("reopened");
    expect(document.querySelectorAll(".plugin-app-mount")).toHaveLength(1);
    label = "still live";
    await act(async () => app.refresh());
    expect(after.textContent).toBe("still live");
    act(() => { app.destroy(); app.destroy(); });
    expect(after.childNodes).toHaveLength(0);
  });

  it("keeps simultaneous application roots independent", async () => {
    const a = createStudioApp("one", () => "A"), b = createStudioApp("two", () => "B");
    await act(async () => { a.renderContent(document.body); b.renderContent(document.body); });
    expect(document.body.textContent).toBe("AB");
    act(() => a.destroy());
    expect(document.body.textContent).toBe("B");
    act(() => b.destroy());
  });
});

it("respects IME composition and Markdown selections", () => {
  expect(isImeComposing({ keyCode: 229 })).toBe(true);
  expect(isImeComposing({ isComposing: true })).toBe(true);
  expect(isImeComposing(null, true)).toBe(true);
  expect(isImeComposing({ keyCode: 13 })).toBe(false);
  const edit = wrapMarkdownSelection("学习中文", 2, 4, "**");
  expect(edit.next).toBe("学习**中文**");
  expect(edit.selection).toEqual({ start: 4, end: 6 });
});

it("normalizes search terms without widening file permissions", () => {
  expect(matchesSearchQuery("Ａbc 比较", ["abc", "比较"])).toBe(true);
  expect(resourceSaveProfile({ outputProfile: IMAGE_METADATA_OUTPUT, mimeType: "text/plain" })).toBe(LEGACY_RESOURCE_SAVE);
  expect(savedResourceLimit({ profile: IMAGE_METADATA_SAVE, mimeType: "text/plain" })).toBe(0);
  expect(savedResourceLimit({ profile: "unknown" })).toBe(0);
});
