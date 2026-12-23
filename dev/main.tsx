import { useState } from "react";
import { createStudioApp } from "../core";
import { isImeComposing } from "../shared/frontend/src/shared/ime";
import { wrapMarkdownSelection } from "../shared/frontend/src/shared/markdownFormatting";
import { version, studioContract } from "../package.json";
import "./style.css";

const byId = (id: string) => document.getElementById(id)!;
byId("version").textContent = "SDK v" + version + " · 接口 " + studioContract;

function Draft() {
  const [text, edit] = useState("这是一个独立运行的应用。");
  const bold = () => {
    const field = byId("draft") as HTMLTextAreaElement;
    const result = wrapMarkdownSelection(text, field.selectionStart, field.selectionEnd, "**");
    edit(result.next);
    requestAnimationFrame(() => {
      field.focus();
      field.setSelectionRange(result.selection?.start ?? result.cursor, result.selection?.end ?? result.cursor);
    });
  };
  return <>
    <label htmlFor="draft">编辑示例</label>
    <textarea id="draft" rows={5} value={text} onChange={e => edit(e.target.value)}
      onKeyDown={e => {
        if (isImeComposing(e.nativeEvent)) return;
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") { e.preventDefault(); bold(); }
      }} />
    <button onClick={bold}>加粗选区</button>
    <small>{Array.from(text).length} 字符</small>
  </>;
}

const app = createStudioApp("sdk.open", () => <Draft />);
const slot = [byId("a"), byId("b")];
let active = 0, mounted = true, step = 0;
function report(action: string) {
  byId("move").textContent = active ? "移到左侧" : "移到右侧";
  byId("reset").textContent = mounted ? "销毁应用" : "重新挂载";
  for (const id of ["move", "refresh"]) (byId(id) as HTMLButtonElement).disabled = !mounted;
  document.querySelector("output")!.textContent = ++step + " · " + action + (mounted ? " · 容器 " + (active ? "B" : "A") : "");
}
const mount = () => { app.renderContent(slot[active]); report("已挂载"); };
byId("move").onclick = () => { active = 1 - active; app.renderContent(slot[active]); report("已移动"); };
byId("refresh").onclick = async () => { await app.refresh(); report("已刷新"); };
byId("reset").onclick = () => {
  mounted = !mounted;
  if (mounted) mount();
  else { app.destroy(); report("已销毁"); }
};
mount();
if (import.meta.hot) import.meta.hot.dispose(() => app.destroy());
