import test from "node:test";
import assert from "node:assert/strict";
import { mediaDirectory, validMediaFilename, imageExtension } from "./media-storage";
import { previewDecision } from "./preview-gate";
test("imagens mantem URL existente e usam apenas pasta persistente na hospedagem",()=>{
  assert.equal(mediaDirectory({AMORA_HOSTED:"true",AMORA_DATA_DIR:"/var/data"}),"/var/data/uploads");
  assert.throws(()=>mediaDirectory({AMORA_HOSTED:"true"}));
  assert.equal(validMediaFilename("abcd-1.jpg"),true);
  for(const name of ["../dev.db","../../.env","x.svg","x.html","a/b.jpg","x.jpg.exe"]) assert.equal(validMediaFilename(name),false);
  assert.equal(imageExtension(Buffer.from("<html>data</html>")),null);
  assert.equal(imageExtension(Buffer.from([137,80,78,71,13,10,26,10,0,0,0,0])), "png");
});
test("preview hospedada privada por padrao, sem senha fica em manutencao",()=>{
  assert.equal(previewDecision({},null),"allow");
  assert.equal(previewDecision({AMORA_HOSTED:"true"},null),"maintenance");
  const env={AMORA_HOSTED:"true", AMORA_PREVIEW_PASSWORD:"fake-preview-only-1234567890"};
  assert.equal(previewDecision(env,null),"challenge");
  assert.equal(previewDecision(env,"Basic "+Buffer.from("amora-preview:wrong").toString("base64")),"challenge");
  assert.equal(previewDecision(env,"Basic "+Buffer.from("amora-preview:"+env.AMORA_PREVIEW_PASSWORD).toString("base64")),"allow");
  assert.equal(previewDecision({...env,AMORA_PUBLIC_SITE:"true"},null),"allow");
});
