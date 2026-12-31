// @vitest-environment jsdom
import { it, vi, expect } from "vitest";
import { openModelPreferences } from "../shared/frontend/src/standalone-settings";

it("offers same-kind aliases and only saves the selected app's stable reference", async () => {
  const state = {
    app:"blog", scene:"lab", status:"shared" as const,
    preferences:{revision:"r1",choices:{}},
    models:(["text","text","image"] as const).map((kind,i)=>({
      kind, provider:"fixture", modelId:"m"+i, name:"alias"+i, alias:"alias"+i,
      supportsImages:false, fingerprint:"x"
    })),
  };
  const save = vi.fn(async () => state);
  const old = HTMLDialogElement.prototype.showModal;
  HTMLDialogElement.prototype.showModal = function(){ this.open = true; };
  try {
    openModelPreferences({ load:async()=>state, save });
    await vi.waitFor(()=>expect(document.querySelectorAll("dialog select")).toHaveLength(2));
    const [kind, model] = Array.from(document.querySelectorAll<HTMLSelectElement>("dialog select"));
    expect(kind.options).toHaveLength(7);
    expect(model.textContent).toMatch(/alias0.*alias1/);
    expect(model.textContent).not.toContain("alias2");
    model.selectedIndex = 2;
    model.dispatchEvent(new Event("change"));
    document.querySelector<HTMLButtonElement>("dialog div button")!.click();
    expect(save).toHaveBeenCalledWith({scene:"lab",revision:"r1",kind:"text",
      choice:{mode:"studio",provider:"fixture",modelId:"m1"}});
  } finally {
    document.querySelector("dialog")?.remove();
    HTMLDialogElement.prototype.showModal = old;
  }
});
