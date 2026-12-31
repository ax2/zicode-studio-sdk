import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createServer } from "node:http";
import { once } from "node:events";
import { aliasDirectory, describeModels, appPreferences, resolveModel, modelKinds, studioSettingsHandler } from "../shared/public/standalone-settings-server.js";

function fixture(t) {
  const dir=mkdtempSync(join(tmpdir(),"models-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return dir;
}

test("aliases are unique across the directory, survive renames and never silently remap", t=>{
  const dir=fixture(t);
  const entries=modelKinds.flatMap(kind=>[1,2].map(i=>({provider:"a",modelId:kind+i,alias:kind+" "+i,kind,primary:i===1})));
  const first=aliasDirectory(dir,{revision:aliasDirectory(dir).revision,entries});
  const models=describeModels(entries,first.entries);
  for (const kind of modelKinds) {
    const one=models.find(m=>m.modelId===kind+"1");
    const two=models.find(m=>m.modelId===kind+"2");
    assert.equal(resolveModel(kind,models),one);
    const choice={...two,mode:"studio"};
    assert.equal(resolveModel(kind,models,choice),two);
    assert.equal(resolveModel(kind,[one],choice),null);
  }
  assert.throws(()=>aliasDirectory(dir,{revision:first.revision,entries:[...entries,{...entries[0],modelId:"other",primary:false}]}));
  const renamed=aliasDirectory(dir,{revision:first.revision,entries:entries.map(e=>({...e,alias:e.alias+" x"}))});
  assert.throws(()=>aliasDirectory(dir,{revision:first.revision,entries:[]}));
  assert.equal(resolveModel("text",describeModels(entries,renamed.entries),{mode:"studio",...entries[0]}).alias,"text 1 x");
});

test("application scopes, validation, concurrency and explicit inheritance", t=>{
  const dir=fixture(t);
  for(const app of ["blog","browser","mail","notes","tools","visual-assets"]){
    const {revision}=appPreferences(dir,app);
    const choice={mode:"local",alias:app,modelId:"draft",endpoint:"http://127.0.0.1:11434/v1",apiKey:"PRIVATE"};
    assert.throws(()=>appPreferences(dir,app,{revision,kind:"text",choice:{...choice,endpoint:"http://external.invalid/"}}));
    const saved=appPreferences(dir,app,{revision,kind:"text",choice});
    assert.equal(saved.choices.text.alias,app);
    assert.doesNotMatch(readFileSync(join(dir,"app-models-"+app+".json"),"utf8"),/PRIVATE/);
    assert.throws(()=>appPreferences(dir,app,{revision,kind:"text",choice}));
    const inherited=appPreferences(dir,app,{revision:saved.revision,kind:"text",choice:{mode:"default"}});
    assert.equal(inherited.choices.text.mode,"default");
  }
  assert.throws(()=>appPreferences(dir,"../blog"));
});

test("standalone local completion needs approval and an unchanged fingerprint, even without desktop",async t=>{
  const old=process.env.ZICODE_STUDIO_SETTINGS_ROOT;
  process.env.ZICODE_STUDIO_SETTINGS_ROOT=fixture(t);
  t.after(()=>{if(old===undefined)delete process.env.ZICODE_STUDIO_SETTINGS_ROOT;else process.env.ZICODE_STUDIO_SETTINGS_ROOT=old;});
  let count=0;
  const api=createServer((req,res)=>{
    assert.equal(req.url,"/v1/chat/completions");assert.equal(req.headers.authorization,"Bearer fixture");
    count++;res.end(JSON.stringify({choices:[{message:{content:"ok"}}]}));
  }).listen(0,"127.0.0.1");
  const server=createServer(studioSettingsHandler("blog")).listen(0,"127.0.0.1");
  t.after(()=>{server.close();api.close();});
  await once(server,"listening");
  const origin="http://127.0.0.1:"+server.address().port;
  const post=(path,body,from=origin)=>fetch(origin+"/__studio/"+path,{method:"POST",headers:{Origin:from,"X-Studio-Settings":"1","Content-Type":"application/json"},body:JSON.stringify(body)});
  const initial=await (await post("settings")).json();
  const edit={scene:initial.scene,action:"save",revision:initial.preferences.revision,kind:"text",key:"fixture",
    choice:{mode:"local",alias:"Writer",modelId:"example",endpoint:"http://127.0.0.1:"+api.address().port+"/v1"}};
  assert.equal((await post("model-preferences",edit,"https://else.invalid")).status,403);
  const state=await (await post("model-preferences",edit)).json();
  assert.doesNotMatch(JSON.stringify(state),/fixture/);
  const req={scene:initial.scene,kind:"text",action:"request",prompt:"hello",expectedRevision:state.preferences.revision,expectedModelFingerprint:state.effective.fingerprint};
  assert.equal((await post("model-preferences",req)).ok,false);
  assert.equal((await post("model-preferences",{...req,confirmed:true,expectedModelFingerprint:"wrong"})).ok,false);
  const out=await (await post("model-preferences",{...req,confirmed:true})).json();
  assert.equal(out.text,"ok");assert.equal(count,1);
});
