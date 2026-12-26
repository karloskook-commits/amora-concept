// Use somente apos npm run build. Inicia um servidor local com SQLite e credenciais FICTICIOS.
import assert from "node:assert/strict";
import { spawnSync, spawn } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { SignJWT } from "jose";
import { createServer } from "node:net";
const dir=mkdtempSync(join(tmpdir(),"amora-session-smoke-"));
const dbPath=join(dir,"session.sqlite");
const schema=join(dir,"schema.prisma");
const config=join(dir,"prisma.config.ts");
const dbUrl="file:"+dbPath.replace(/\\/g,"/");
const secret="fixture-only-amora-session-test-not-a-real-secret";
let child;
try {
  writeFileSync(schema,readFileSync("prisma/schema.prisma"));
  writeFileSync(config,"export default "+JSON.stringify({schema,datasource:{url:dbUrl}}));
  const ddl=spawnSync(process.execPath,[resolve("node_modules/prisma/build/index.js"),"migrate","diff","--from-empty","--to-schema",schema,"--script","--config",config],{cwd:dir,env:{...process.env,DATABASE_URL:dbUrl},encoding:"utf8",timeout:60000});
  assert.equal(ddl.status,0,ddl.stderr);
  const db=new DatabaseSync(dbPath);
  db.exec(ddl.stdout);
  const now=Date.now();
  for(const [id,role] of [["fake-a","CUSTOMER"],["fake-b","ADMIN"]]){
    db.prepare('INSERT INTO "User" ("id","name","email","passwordHash","role","createdAt","updatedAt") VALUES (?,?,?,?,?,?,?)').run(id,id,id+"@amora.invalid","FAKE",role,now,now);
  }
  db.close();
  const server=createServer(); await new Promise(r=>server.listen(0,"127.0.0.1",r)); const port=server.address().port; await new Promise(r=>server.close(r));
  const base="http://127.0.0.1:"+port;
  child=spawn(process.execPath,[resolve("node_modules/next/dist/bin/next"),"start","-H","127.0.0.1","-p",String(port)],{
    env:{...process.env,NODE_ENV:"production",DATABASE_URL:dbUrl,AUTH_SECRET:secret,AMORA_HOSTED:"false",MERCADO_PAGO_LIVE_ENABLED:"false",MERCADO_PAGO_PIX_ENABLED:"false",MERCADO_PAGO_TEST_ENABLED:"false",MELHOR_ENVIO_ENABLED:"false"},stdio:"ignore"});
  let ready=false;for(let i=0;i<100;i++){try{ready=(await fetch(base+"/api/auth/me")).ok;if(ready)break;}catch{}await new Promise(r=>setTimeout(r,100));}
  assert.ok(ready,"Servidor fictício não iniciou");
  async function cookie(id,role){const t=await new SignJWT({role,name:id}).setProtectedHeader({alg:"HS256"}).setSubject(id).setIssuedAt().setExpirationTime("5m").sign(new TextEncoder().encode(secret));return "amora_session="+t;}
  const a=await cookie("fake-a","CUSTOMER"), b=await cookie("fake-b","ADMIN");
  const request=(path,c,expected,options={})=>fetch(base+path,{...options,headers:{cookie:c,...(expected===null?{}:{"x-amora-expected-account":expected}),"content-type":"application/json"}});
  assert.equal((await (await request("/api/auth/me",a,null)).json()).user.id,"fake-a");
  assert.equal((await (await request("/api/auth/me",b,null)).json()).user.id,"fake-b");
  for(const path of ["/api/orders?mine=1","/api/addresses","/api/favorites"]){
    assert.equal((await request(path,b,"fake-a")).status,401);
    assert.equal((await request(path,a,"fake-a")).status,200);
  }
  for(const path of ["/api/shipping/quote","/api/payments/live"]){
    assert.equal((await request(path,b,"fake-a",{method:"POST",body:"{}"})).status,401);
    assert.equal((await request(path,b,null,{method:"POST",body:"{}"})).status,409);
    assert.equal((await request(path,a,"fake-a",{method:"POST",body:"{}"})).status,400);
  }
  const staleLogout=await request("/api/auth/logout",b,"fake-a",{method:"POST"});
  assert.equal(staleLogout.status,409);
  assert.equal(staleLogout.headers.get("set-cookie"),null);
  const freshLogout=await request("/api/auth/logout",a,"fake-a",{method:"POST"});
  assert.equal(freshLogout.status,200);
  assert.ok(freshLogout.headers.get("set-cookie")?.includes("amora_session="));
  const check=new DatabaseSync(dbPath,{readOnly:true});
  assert.equal(check.prepare('SELECT COUNT(*) AS n FROM "Order"').get().n,0);check.close();
  console.log("HTTP isolado: identidades distintas, consultas e compras antigas recusadas, logout antigo bloqueado. Zero pedidos criados.");
}finally{if(child && child.exitCode===null){const closed=new Promise(r=>child.once("exit",r));child.kill();await closed;}rmSync(dir,{recursive:true,force:true});}
