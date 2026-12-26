import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, rmSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { createPrismaClient } from "../src/lib/prisma-factory";
import { registerBrand, reserveProductSku } from "../src/lib/brand-codes";
import { migrateBrands } from "./migrar-marcas.mjs";
const requireLocal = createRequire(import.meta.url);
const { DatabaseSync } = requireLocal("node:sqlite") as { DatabaseSync: new(path:string, options?:{readOnly?:boolean}) => { exec(sql:string): void; prepare(sql:string): { run(...args:(string|number)[]):unknown; get(...args:(string|number)[]):Record<string,unknown>|undefined }; close():void } };
const dir = mkdtempSync(join(tmpdir(), "amora-marcas-test-"));
const file = join(dir, "fixture.db");
let p: ReturnType<typeof createPrismaClient> | undefined;
async function main() {
  // Create a database with the old schema, exclusively in an isolated directory.
  const original = readFileSync(resolve("prisma/schema.prisma"), "utf8")
    .replace(/model Brand \{[\s\S]*?\n\}/, "")
    .replace(/model SkuReservation \{[\s\S]*?\n\}/, "")
    .replace(/^\s*brandId\s+String\?\s*$/m, "")
    .replace(/^\s*brand\s+Brand\?.*$/m, "")
    .replace(/^\s*@@index\(\[brandId\]\)\s*$/m, "");
  const schema = join(dir,"schema.prisma");
  writeFileSync(schema, original);
  const config = join(dir,"prisma.config.ts");
  const url = "file:" + file.replace(/\\/g,"/");
  writeFileSync(config, "export default " + JSON.stringify({ schema, datasource: { url } }));
  const cli = spawnSync(process.execPath, [resolve("node_modules/prisma/build/index.js"),"migrate","diff","--from-empty",
    "--to-schema",schema,"--script","--config",config], { cwd: dir, env: {...process.env,DATABASE_URL:url}, encoding:"utf8",timeout:120000 });
  if (cli.status !== 0) throw new Error(cli.stderr || "Erro ao criar schema fictÃƒÂ­cio.");
  const sqlite = new DatabaseSync(file);
  const now = Date.now();
  try {
    sqlite.exec(cli.stdout);
    sqlite.prepare('INSERT INTO "Category" (id,name,slug,updatedAt) VALUES (?,?,?,?)').run("cat","Scrubs","scrubs",now);
    sqlite.prepare('INSERT INTO "Product" (id,name,slug,description,categoryId,gender,priceCents,saleCents,sku,updatedAt) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run("legado","Produto legado","legado","", "cat","feminino",2000,2000,"AMO-0001",now);
    sqlite.prepare('INSERT INTO "ProductVariant" (id,productId,sku,size,color,stock) VALUES (?,?,?,?,?,?)')
      .run("var-antiga","legado","SKU-VAR-ANTIGO","P","Vinho",0);
    sqlite.prepare('INSERT INTO "User" (id,name,email,passwordHash,createdAt,updatedAt) VALUES (?,?,?,?,?,?)')
      .run("cliente","Teste","test@amora.invalid","FAKE",now,now);
    sqlite.prepare('INSERT INTO "Order" (id,number,userId,subtotalCents,shippingCents,totalCents,shippingProvider,shippingName,shippingMinDays,shippingMaxDays,addressSnapshot,updatedAt) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
      .run("pedido",1001,"cliente",2000,0,2000,"RETIRADA","Retirada",0,0,"{}",now);
    sqlite.prepare('INSERT INTO "OrderItem" (id,orderId,variantId,productName,size,color,sku,unitCents,quantity) VALUES (?,?,?,?,?,?,?,?,?)')
      .run("item","pedido","var-antiga","Produto legado","P","Vinho","SKU-VAR-ANTIGO",2000,1);
  } finally { sqlite.close(); }
  const migrated = migrateBrands(file,join(dir,"backup"));
  assert.equal(migrated.changed,true);
  assert.ok(migrated.backup);
  const saved = new DatabaseSync(migrated.backup!,{readOnly:true});
  try {
    assert.equal(saved.prepare('SELECT sku FROM "Product" WHERE id = ?').get("legado")?.sku,"AMO-0001");
    assert.equal(saved.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='Brand'").get(),undefined);
  } finally { saved.close(); }
  assert.equal(migrateBrands(file,join(dir,"backup")).changed,false);
  p=createPrismaClient({path:file});
  const db = p;
  const paths=await db.$queryRawUnsafe<{name:string,file:string}[]>("PRAGMA database_list");
  assert.equal(realpathSync(paths.find(x=>x.name==="main")!.file),realpathSync(file));
  const old = await db.product.findUniqueOrThrow({where:{id:"legado"},include:{variants:true}});
  assert.equal(old.sku,"AMO-0001");
  assert.equal(old.brandId,null);
  assert.equal(old.variants[0].sku,"SKU-VAR-ANTIGO");
  assert.equal(old.variants[0].stock,0);
  assert.equal((await db.orderItem.findUniqueOrThrow({where:{id:"item"}})).variantId,"var-antiga");
  console.log("Migracao e backup aprovados: produto, SKU, estoque zero e pedido anteriores preservados.");
  const brand = (name:string) => db.$transaction(tx=>registerBrand(tx,name));
  const amora=await brand("Amora");
  assert.equal(amora.prefix,"AMO");
  assert.equal((await brand("ÃƒÂMORA")).id,amora.id);
  const another=await brand("Amorinha");
  assert.notEqual(another.prefix,amora.prefix);
  const nike=await brand("Nike");
  assert.equal(nike.prefix,"NIK");
  const add = (id:string,b:typeof amora,requested="") => db.$transaction(async tx=>{
    const sku=await reserveProductSku(tx,id,b,requested);
    return tx.product.create({data:{id,name:id,slug:id,description:"",categoryId:"cat",brandId:b.id,
      gender:"feminino",priceCents:2000,saleCents:2000,sku,variants:{create:{sku:id+"-variant",size:"P",color:"Azul",stock:1}}},include:{variants:true}});
  });
  const first=await add("first",amora);
  assert.equal(first.sku,"AMO-0002"); // Skips old unbranded product reservation.
  assert.equal((await add("nike",nike)).sku,"NIK-0001");
  await db.productVariant.update({where:{id:first.variants[0].id},data:{stock:0}});
  await db.productVariant.update({where:{id:first.variants[0].id},data:{stock:6}});
  assert.equal((await db.product.findUniqueOrThrow({where:{id:first.id}})).sku,first.sku);
  await assert.rejects(()=>add("duplicate",amora,"amo-0002"));
  await assert.rejects(()=>add("wrongbrand",amora,"NIK-0040"));
  const changed=await db.$transaction(async tx=>{
    const sku=await reserveProductSku(tx,first.id,amora,"amo-0099",first.sku);
    return tx.product.update({where:{id:first.id},data:{sku}});
  });
  assert.equal(changed.sku,"AMO-0099");
  await assert.rejects(()=>add("oldsku",amora,"AMO-0002"));
  await db.product.delete({where:{id:first.id}});
  await assert.rejects(()=>add("deletedsku",amora,"AMO-0099"));
  assert.equal((await add("second",amora)).sku,"AMO-0003");
  await db.$transaction(async tx=>{
    const sku=await reserveProductSku(tx,old.id,amora,old.sku,old.sku);
    await tx.product.update({where:{id:old.id},data:{sku,brandId:amora.id}});
  });
  assert.equal((await db.product.findUniqueOrThrow({where:{id:old.id}})).sku,"AMO-0001");
  assert.equal(migrateBrands(file,join(dir,"backup")).changed,false);
  console.log("OK: marcas, sequencias independentes, SKU historico, edicao, exclusao, estoque zero e reposicao validados. Apenas banco ficticio.");
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{ await p?.$disconnect(); try { rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200}); } catch { console.warn("Banco temporario nao removido."); } });
