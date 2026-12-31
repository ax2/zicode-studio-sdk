/** Only public, read-only information. A reference alone grants no inference capability. */
export type SharedModelRef = { provider: string; modelId: string };
export type SharedModel = SharedModelRef & { name: string; fingerprint: string; supportsImages: boolean; alias?:string; kind?:ModelKind; primary?:boolean };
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
  preferences?: Preferences;
  resolved?: Partial<Record<ModelKind,SharedModel|null>>;
  imageSelection?: SharedModelRef|null;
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
      if (data && (["shared", "references-only", "models-unavailable"].includes(data.status) || data.preferences)) return data;
    }
  } catch { /* Static previews and older standalone hosts can run offline. */ }
  finally { clearTimeout(timeout); }
  return { status: "unavailable" };
}

type Reference = { provider:string; modelId:string };
export type ModelKind = "text"|"image"|"video"|"multimodal"|"embedding"|"audio"|"rerank";
type Item = SharedModel;
type Choice = ({ mode:"studio" } & Reference) | {mode:"default"|"vector"}
  | {mode:"local";alias:string;modelId:string;endpoint:string};
type Preferences = { revision:string; choices:Partial<Record<ModelKind,Choice>> };
type Directory = StandaloneSettings;
type Change = {scene:string; revision:string; kind:ModelKind; choice:Choice; key?:string};
type Bridge = { load:()=>Promise<Directory>; save:(change:Change)=>Promise<Directory> };

const labels = {
  text:["文本","Text"], image:["图像","Image"], video:["视频","Video"], multimodal:["多模态","Multimodal"],
  embedding:["向量","Embeddings"], audio:["音频","Audio"], rerank:["重排","Reranking"],
};
const identifier = (m:Reference) => JSON.stringify([m.provider,m.modelId]);
export function openModelPreferences(bridge:Bridge) {
  const zh = !document.documentElement.lang.startsWith("en");
  const tr = (a:string,b:string) => zh ? a : b;
  function el<K extends keyof HTMLElementTagNameMap>(tag:K, text="") {
    const node=document.createElement(tag);
    node.textContent=text;
    return node;
  }
  const dialog=el("dialog");
  dialog.style.cssText="width:min(30rem,85vw);max-height:80vh;overflow:auto;border:1px solid #8886;border-radius:14px;padding:22px;line-height:1.6;color:CanvasText;background:Canvas;box-shadow:0 12px 50px #0003";
  const title=tr("Studio 共享设置","Studio settings");
  dialog.setAttribute("aria-label",title);
  const body=el("div"), status=el("p",tr("正在读取…","Loading…")), close=el("button",tr("关闭","Close"));
  status.setAttribute("role","status");
  close.onclick=()=>dialog.close();
  dialog.addEventListener("close",()=>dialog.remove(),{once:true});
  dialog.append(el("h2",title),body,status,close);
  document.body.append(dialog);
  dialog.showModal();
  function error() {
    status.textContent=tr("配置已变更或无效。请关闭后重试。","Settings changed or invalid. Reopen to retry.");
  }
  function render(state:Directory, kind:ModelKind="text") {
    if(!dialog.open) return;
    body.replaceChildren();
    status.textContent="";
    const {preferences,scene}=state;
    body.append(el("small",[state.app,scene,state.locale,state.theme].filter(Boolean).join(" · ")));
    if(!scene || !preferences) {
      status.textContent=tr("未连接可编辑的本地模型服务。","No editable local model service.");
      for (const m of state.models ?? []) body.append(el("p",m.name+" · "+m.provider+" / "+m.modelId));
      if(state.defaultModel) body.append(el("p",state.defaultModel.provider+" / "+state.defaultModel.modelId));
      return;
    }
    body.append(el("h3",tr("应用模型设置","App model settings")));
    function field(label:string, control:HTMLElement,parent:HTMLElement=body) {
      const box=el("label",label);
      box.style.cssText="display:grid;gap:5px;margin:12px 0;font-size:14px";
      control.style.cssText="width:100%;min-width:0;font:inherit;color:inherit;background:inherit;border:1px solid #8888;border-radius:6px;padding:7px;box-sizing:border-box";
      box.append(control);parent.append(box);
    }
    const category=el("select");
    for(const [id,pair] of Object.entries(labels))category.add(new Option(pair[zh?0:1],id));
    category.value=kind;
    category.onchange=()=>render(state,category.value as ModelKind);
    field(tr("用途","Purpose"),category);
    const selected=preferences.choices[kind];
    const old=kind==="text"?state.selection:kind==="image"?state.imageSelection:null;
    const ref=selected?.mode==="studio"?selected:!selected?old:undefined;
    const select=el("select");
    select.add(new Option(tr("跟随 Studio 默认","Use Studio default"),"default"));
    const available=(state.models as Item[] ?? []).filter(m=>m.kind===kind || (kind==="text" && m.kind==="multimodal"));
    for(const m of available)select.add(new Option((m.alias||m.name)+" · "+m.provider+" / "+m.modelId,identifier(m)));
    if(kind==="image" && state.app==="blog")select.add(new Option(tr("用文本模型绘制矢量插画","Vector drawing with text model"),"vector"));
    select.add(new Option(tr("本应用独立配置","App-specific model"),"local"));
    if(ref && !available.some(m=>identifier(m)===identifier(ref)))select.add(new Option(tr("不可用","Unavailable")+" · "+ref.modelId,identifier(ref)));
    select.value=ref?identifier(ref):selected?.mode||"default";
    field(tr("使用模型","Use model"),select);
    const current=state.resolved?.[kind];
    body.append(el("p",tr("当前生效　","Active　")+(current?current.name+" · "+current.modelId:tr("未配置或不可用","Not configured or unavailable"))));
    if (!selected && old) body.append(el("small",tr("沿用旧版选择。选「跟随 Studio 默认」可取消。","Previous selection retained. Choose Studio default to clear it.")));
    const custom=el("div");
    const local=selected?.mode==="local"?selected:null;
    const input=(label:string,value="",hint="")=>{
      const control=el("input");
      control.value=value;control.placeholder=hint;control.autocomplete="off";field(label,control,custom);
      return control;
    };
    const alias=input(tr("本地别名","Local alias"),local?.alias);alias.maxLength=64;
    const model=input(tr("模型 ID","Model ID"),local?.modelId);
    const endpoint=input(tr("兼容 OpenAI 的基础地址","OpenAI-compatible base URL"),local?.endpoint,"https://…/v1");
    const secret=input(tr("API 密钥（可选，仅本次运行）","API key (optional, this session only)"));secret.type="password";
    custom.append(el("small",tr("重新保存或重启后需重新输入密钥。地址、模型与别名只供本应用使用。","Re-enter the key after saving again or restarting. Endpoint, model and alias are scoped to this app.")));
    const save=el("button",tr("保存此用途","Save selection"));
    save.style.cssText="padding:7px 14px;margin-top:12px;cursor:pointer";
    function refresh(){
      custom.hidden=select.value!=="local";
      save.disabled=!["default","local","vector"].includes(select.value)&&!available.some(m=>identifier(m)===select.value);
    }
    select.onchange=refresh;refresh();
    body.append(custom,save);
    if(kind!=="text" && !(kind==="image" && (state.app==="blog" || state.app==="visual-assets")))body.append(el("p",tr("此用途仅保存选择，执行需要应用适配。","Saves the choice. Execution requires an app adapter.")));
    save.onclick=async()=>{
      const target=available.find(m=>identifier(m)===select.value);
      const choice:Choice=target?{ mode:"studio",provider:target.provider,modelId:target.modelId }
        :select.value==="local"?{ mode:"local",alias:alias.value.trim(),modelId:model.value.trim(),endpoint:endpoint.value.trim() }
        :{mode:select.value==="vector"?"vector":"default"};
      if(choice.mode==="local" && (!choice.alias||!choice.modelId||!choice.endpoint)){
        status.textContent=tr("请填写别名、模型和地址。","Enter alias, model and endpoint.");return;
      }
      save.disabled=category.disabled=select.disabled=true;
      try {
        const next=await bridge.save({kind,choice,scene,revision:preferences!.revision,...(choice.mode==="local"&&{key:secret.value})});
        render(next,kind);status.textContent=tr("已保存。下一次请求将使用新选择。","Saved. Applies to the next request.");
      }catch{error();save.disabled=category.disabled=select.disabled=false;}
      finally{secret.value="";}
    };
  }
  void bridge.load().then(data=>render(data)).catch(error);
}


async function preferenceCall(payload:object,signal?:AbortSignal) {
  const response=await fetch("/__studio/model-preferences",{method:"POST",headers:{"X-Studio-Settings":"1","Content-Type":"application/json"},
    body:JSON.stringify(payload),credentials:"omit",redirect:"error",cache:"no-store",signal});
  if(!response.ok) throw Error("module_model_config_changed");
  return response.json();
}

export function standaloneModels(kind:"text"|"image"="text") {
  const load = async () => {
    const state = await loadStudioSettings() as Directory;
    if (!state.preferences || !state.scene) throw Error("module_model_unavailable");
    const models = (state.models as Item[] || []).filter(m=>m.kind===kind || (kind==="text" && m.kind==="multimodal"));
    const choice=state.preferences.choices[kind];
    const effective=state.resolved?.[kind] || null;
    const selection=choice?.mode==="studio"?{provider:choice.provider,modelId:choice.modelId}
      : choice?.mode==="local" ? {provider:"app-local",modelId:choice.modelId}
      : !choice?(kind === "image" ? state.imageSelection : state.selection) ?? null:null;
    return {models,selection,effective,revision:state.preferences.revision,scene:state.scene};
  };
  return {
    load,openSettings:showStudioSettings,
    async select(selection:Reference|null,revision:string) {
      const {scene}=await load();
      await preferenceCall({action:"save",scene,kind,revision,
        choice:selection?{ mode:"studio",provider:selection.provider,modelId:selection.modelId }:{mode:"default"}});
      return load();
    },
    async request(input:{prompt:string;confirmed:true;revision:string;fingerprint:string;signal?:AbortSignal}) {
      const state=await load();
      if(!input.confirmed || state.revision!==input.revision || input.fingerprint!==state.effective?.fingerprint)
        throw Error("module_model_config_changed");
      return preferenceCall({action:"request",scene:state.scene,kind,prompt:input.prompt,confirmed:true,
        expectedRevision:input.revision,expectedModelFingerprint:input.fingerprint},input.signal);
    },
  };
}

export function showStudioSettings() {
  openModelPreferences({
    load:loadStudioSettings,
    async save(change) {
      return preferenceCall({...change,action:"save"});
    },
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
