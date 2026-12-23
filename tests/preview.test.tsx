import { act } from "react";
import { expect, it } from "vitest";
import page from "../index.html?raw";

it("runs the isolated preview and keeps a draft until explicitly destroyed", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const tree = new DOMParser().parseFromString(page, "text/html");
  document.body.append(tree.querySelector("main")!);
  await act(async () => { await import("../dev/main"); });
  const draft = document.querySelector("textarea")!;
  const initial = draft.value;
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
  act(() => {
    set.call(draft, "未保存的草稿");
    draft.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const press = async (id: string) => act(async () => document.getElementById(id)!.click());
  await press("move");
  await press("refresh");
  expect(document.querySelector("#b textarea")).toBe(draft);
  expect(draft.value).toBe("未保存的草稿");
  await press("reset");
  expect(document.querySelector("textarea")).toBeNull();
  expect(document.querySelector<HTMLButtonElement>("#move")?.disabled).toBe(true);
  await press("reset");
  expect(document.querySelector("textarea")?.value).toBe(initial);
  await press("reset");
});
