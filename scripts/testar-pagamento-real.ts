// Uses a fresh TEMPORARY SQLite file. No Mercado Pago or production DB access.
// Run from the directory containing package.json: npx tsx scripts/testar-estoque.ts
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import type { PrismaClient } from "../src/generated/prisma/client";
import { createPrismaClient } from "../src/lib/prisma-factory";
import type { ReservedOrderDraft } from "../src/lib/order-inventory";
import { reserveLiveDraft, resumeLiveOrder, applyLiveRemote, cancelLiveOrder } from "../src/lib/mp-live-order";
import { localLiveId } from "../src/lib/mp-live-core";
import { LIVE_ORIGIN, type LiveConfig } from "../src/lib/mp-live-config";
import type { liveProvider } from "../src/lib/mp-live-provider";

const requireLocal = createRequire(import.meta.url);
const dir = mkdtempSync(join(tmpdir(), "amora-checkout-real-"));
const dbPath = join(dir, "estoque.sqlite");
const schemaPath = join(dir, "schema.prisma");
const dbUrl = "file:" + dbPath.replace(/\\/g, "/");
let db: PrismaClient | undefined;
let second: PrismaClient | undefined;
const txOptions = { maxWait: 10000, timeout: 20000 };

async function main() {
  const original = readFileSync(resolve("prisma/schema.prisma"), "utf8");
  // Use an explicit config and schema in the isolated directory.
  if (!/provider\s*=\s*"sqlite"/.test(original) || /url\s*=\s*env\("DATABASE_URL"\)/.test(original))
    throw new Error("Schema Prisma 7 inesperado; teste interrompido por segurança.");
  writeFileSync(schemaPath, original);
  const configPath = join(dir, "prisma.config.ts");
  writeFileSync(configPath, "export default " + JSON.stringify({
    schema: schemaPath, datasource: { url: dbUrl },
  }) + ";\n");
  const cli = resolve("node_modules/prisma/build/index.js");
  const command = spawnSync(process.execPath, [cli, "migrate", "diff", "--from-empty", "--to-schema", schemaPath, "--script", "--config", configPath], {
    cwd: dir, env: { ...process.env, DATABASE_URL: dbUrl, PRISMA_HIDE_UPDATE_MESSAGE: "1" },
    encoding: "utf8", timeout: 120000,
  });
  if (command.error || command.status !== 0)
    throw new Error("Não foi possível criar o SQLite temporário. " + (command.error?.message || command.stderr || command.stdout || "Prisma falhou"));
  // Apply the generated DDL to the fresh temporary file using Node 24 SQLite.
  // No migrate/reset/db push command ever targets the store's own database.
  const { DatabaseSync } = requireLocal("node:sqlite") as {
    DatabaseSync: new (filename: string) => { exec(sql: string): void; prepare(sql: string): { run(...args: (string | number)[]): unknown }; close(): void };
  };
  const fixture = new DatabaseSync(dbPath);
  const legacyMs = Date.parse("2026-01-15T12:34:56.789Z");
  try {
    fixture.exec(command.stdout);
    fixture.prepare('INSERT INTO "User" ("id","name","email","passwordHash","createdAt","updatedAt") VALUES (?,?,?,?,?,?)')
      .run("legacy-user", "Fixture de data antiga", "legacy@amora.invalid", "SIMULACAO-ISOLADA", legacyMs, legacyMs);
  } finally { fixture.close(); }
  db = createPrismaClient({ path: dbPath });
  second = createPrismaClient({ path: dbPath });
  const p = db;
  const q = second;
  // Check the actual opened path before making ANY writes via Prisma Client.
  for (const client of [p, q]) {
    const paths = await client.$queryRawUnsafe<{ name: string; file: string }[]>("PRAGMA database_list");
    const mainDb = paths.find(entry => entry.name === "main")?.file;
    if (!mainDb || realpathSync(mainDb) !== realpathSync(dbPath))
      throw new Error("Banco não é o SQLite temporário. Nenhum teste será executado.");
  }
  console.log("SQLite temporário confirmado. Banco da loja não será utilizado.");

  const config: LiveConfig = { token:"APP_USR-FAKE-FIXTURE-ONLY", secret:"FAKE-SECRET-ONLY", sellerId:"123456", applicationId:"987654", origin:LIVE_ORIGIN };
  const category = await p.category.create({data:{name:"Teste",slug:"teste"}});
  const product = await p.product.create({data:{name:"Scrub ficticio",slug:"teste",description:"Fixture",categoryId:category.id,gender:"feminino",sku:"TEST",priceCents:12000,saleCents:12000}});
  const variant = await p.productVariant.create({data:{productId:product.id,sku:"VAR",size:"P",color:"Vinho",stock:5}});
  const users = await Promise.all(["a","b","c"].map(n=>p.user.create({data:{name:n,email:n+"@amora.invalid",passwordHash:"FAKE"}})));
  const draft = (user: typeof users[number], attempt:string, qty:number):ReservedOrderDraft => ({
    id:localLiveId(user.id,attempt),userId:user.id,
    items:[{variantId:variant.id,sku:variant.sku,productName:product.name,size:variant.size,color:variant.color,unitCents:12000,quantity:qty}],
    subtotalCents:12000*qty, totalCents:12000*qty, shippingCents:0,
    shippingProvider:"RETIRADA",shippingName:"Retirada",shippingMinDays:0,shippingMaxDays:0,addressSnapshot:"{}"
  });
  const stock = async () => (await p.productVariant.findUniqueOrThrow({where:{id:variant.id}})).stock;
  const reserve = (d:ReservedOrderDraft,user:typeof users[number]) => p.$transaction(tx=>reserveLiveDraft(tx,d,user.email,config),txOptions);
  type Remote = Record<string,unknown>;
  const remotes = new Map<string, Remote>();
  let counter=0, now=Date.now(), failCreate=false;
  const createRemote = (d:{id:string;totalCents:number}) => {
    const id = "ORDSIMULATED" + String(++counter).padStart(6,"0");
    const remote = {id,external_reference:d.id,type:"online",processing_mode:"manual",user_id:config.sellerId,
      integration_data:{application_id:config.applicationId},currency:"BRL",country_code:"BRA",total_amount:(d.totalCents/100).toFixed(2),
      total_paid_amount:"0.00",status:"created",status_detail:"created",last_updated_date:new Date(++now).toISOString(),
      checkout_url:"https://www.mercadopago.com.br/checkout/v1/redirect?order_id="+id};
    remotes.set(id,remote);
    return remote;
  };
  const update = (id:string, patch:Remote) => {
    const r = {...remotes.get(id)!,...patch,last_updated_date:new Date(++now).toISOString()};
    remotes.set(id,r); return r;
  };
  const provider:ReturnType<typeof liveProvider> = {
    async assertSeller(){},
    async create(d){const r=createRemote(d); if(failCreate) throw new Error("Resposta perdida"); return r;},
    async get(id){return remotes.get(id)!;},
    async cancel(id){return update(id,{status:"canceled",status_detail:"canceled"});}
  };
  const d1=draft(users[0],"1",2);
  const first=await reserve(d1,users[0]);
  assert.equal(await stock(),3);
  assert.equal((await reserve(d1,users[0])).reused,true);
  await assert.rejects(()=>reserve(draft(users[0],"other",1),users[0]));
  assert.equal(await stock(),3);
  const opened=await resumeLiveOrder(p,first.order,config,provider,true);
  assert.ok("checkoutUrl" in opened && opened.checkoutUrl);
  const linked=await p.order.findUniqueOrThrow({where:{id:d1.id},include:{items:true}});
  const rid=linked.mpPreferenceId!;
  assert.equal(counter,1);
  // Reproduce the live response seen on an initial order, including the
  // REVIEW marker persisted by the old parser at the very same provider version.
  const withoutOptional = { ...remotes.get(rid)! };
  delete withoutOptional.status_detail;
  delete withoutOptional.total_paid_amount;
  remotes.set(rid, withoutOptional);
  const snapshot = JSON.parse(linked.addressSnapshot);
  snapshot._mp.lastDecision = "REVIEW";
  snapshot._mp.review = true;
  const previousReview = await p.order.update({
    where: { id: d1.id }, data: { addressSnapshot: JSON.stringify(snapshot) }, include: { items: true }
  });
  const recovered = await resumeLiveOrder(p, previousReview, config, provider, true);
  assert.ok("checkoutUrl" in recovered && recovered.checkoutUrl);
  assert.equal(recovered.review, false);
  assert.equal(recovered.paymentStatus, "PENDENTE");
  assert.equal(await stock(),3);
  assert.equal(counter,1);
  console.log("Order real inicial sem campos opcionais: retomada da mesma cobranca, sem baixa adicional.");
  // Reproduce the observed production Pix response and its old REVIEW marker.
  const waiting = update(rid, { status: "action_required", status_detail: "waiting_transfer",
    total_paid_amount: undefined, transactions: { payments: [{
      status: "action_required", status_detail: "waiting_transfer", amount: "240",
      payment_method: { id: "pix", type: "bank_transfer" },
    }] } });
  const current = await p.order.findUniqueOrThrow({ where: { id: d1.id } });
  const prior = JSON.parse(current.addressSnapshot);
  prior._mp.lastUpdated = Date.parse(String(waiting.last_updated_date));
  prior._mp.lastDecision = "REVIEW";
  prior._mp.review = true;
  const pendingReview = await p.order.update({
    where: { id: d1.id }, data: { addressSnapshot: JSON.stringify(prior) }, include: { items: true },
  });
  const resumedPix = await resumeLiveOrder(p, pendingReview, config, provider, true);
  assert.equal(resumedPix.review, false);
  assert.equal(resumedPix.paymentStatus, "PENDENTE");
  assert.equal(resumedPix.paymentMethod, "PIX");
  assert.ok(!("checkoutUrl" in resumedPix));
  assert.equal(await stock(), 3);
  assert.equal(counter, 1);
  console.log("Pix aguardando transferencia: revisao anterior removida, mesma cobranca e estoque reservado.");
  const old=remotes.get(rid)!;
  await assert.rejects(()=>applyLiveRemote(p,{...old,total_amount:"1.00"},config,rid));
  await assert.rejects(()=>applyLiveRemote(p,{...old,user_id:"999"},config,rid));
  const paid=update(rid,{status:"processed",status_detail:"accredited",total_paid_amount:"240.00",
    transactions: { payments: [{ status: "processed", status_detail: "accredited", amount: "240", paid_amount: "240.00", payment_method: { id: "pix" } }] } });
  const confirmed = await applyLiveRemote(p,paid,config,rid);
  assert.equal(confirmed?.paymentStatus,"APROVADO");
  assert.equal(confirmed?.paymentMethod,"PIX");
  await applyLiveRemote(p,paid,config,rid);
  assert.equal((await applyLiveRemote(p,old,config,rid))?.paymentStatus,"APROVADO");
  assert.equal(await stock(),3);
  assert.equal((await applyLiveRemote(p,update(rid,{status:"refunded",status_detail:"refunded"}),config,rid))?.paymentStatus,"REVISAO");
  assert.equal(await stock(),3);
  console.log("1. Reserva unica, retry sem duplicar, aprovacao e refund sem reposicao automatica aprovados.");
  const d2=draft(users[1],"2",1);
  const secondOrder=await reserve(d2,users[1]);
  await resumeLiveOrder(p,secondOrder.order,config,provider,true);
  const linked2=await p.order.findUniqueOrThrow({where:{id:d2.id},include:{items:true}});
  assert.equal(await stock(),2);
  assert.equal((await cancelLiveOrder(p,linked2,config,provider))?.status,"CANCELADO");
  assert.equal(await stock(),3);
  await applyLiveRemote(p,await provider.get(linked2.mpPreferenceId!),config,linked2.mpPreferenceId!);
  assert.equal(await stock(),3);
  console.log("2. Cancelamento confirmado e duplicata do evento devolveram estoque uma unica vez.");
  const d3=draft(users[2],"3",1);
  const third=await reserve(d3,users[2]);
  failCreate=true;
  await assert.rejects(()=>resumeLiveOrder(p,third.order,config,provider,true));
  assert.equal(await stock(),2);
  const rid3="ORDSIMULATED"+String(counter).padStart(6,"0");
  const remote3=remotes.get(rid3)!;
  await assert.rejects(()=>applyLiveRemote(p,{...remote3,checkout_url:"https://invalid.example/"},config,rid3));
  assert.equal((await p.order.findUniqueOrThrow({where:{id:d3.id}})).mpPreferenceId,null);
  await applyLiveRemote(p,remote3,config,rid3);
  const expires=update(rid3,{status:"expired",status_detail:"expired"});
  assert.equal((await applyLiveRemote(p,expires,config,rid3))?.paymentStatus,"EXPIRADO");
  await applyLiveRemote(p,expires,config,rid3);
  assert.equal(await stock(),3);
  console.log("3. Resposta perdida preservou reserva; evento recuperou ID; expiracao restituiu estoque uma unica vez.");

  const pixConfig: LiveConfig = {...config, channel:"pix", applicationId:"456789"};
  const d4 = draft(users[2],"direct-pix",1);
  const direct = await p.$transaction(tx=>reserveLiveDraft(tx,d4,users[2].email,pixConfig),txOptions);
  assert.equal(await stock(),2);
  await assert.rejects(()=>reserve(draft(users[2],"duplicate-pro",1),users[2]));
  const pixId="ORDDIRECTPIXFAKE001";
  const method={id:"pix",type:"bank_transfer",ticket_url:"https://www.mercadopago.com.br/payments/987654321/ticket?hash=fixture",qr_code:"000201FAKEPIXNOTPAYABLE000000000000000000000000"};
  const payment={id:"PAYDIRECTPIXFAKE001",amount:"120.00",status:"action_required",status_detail:"waiting_transfer",payment_method:method};
  let pixRemote:Remote={id:pixId,external_reference:d4.id,type:"online",processing_mode:"automatic",user_id:pixConfig.sellerId,
    integration_data:{application_id:pixConfig.applicationId},country_code:"BRA",total_amount:"120.00",
    status:"action_required",status_detail:"waiting_transfer",last_updated_date:new Date(++now).toISOString(),transactions:{payments:[payment]}};
  let createdPix=0;
  const pixProvider:ReturnType<typeof liveProvider> = {
    async assertSeller(){}, async create(){createdPix++;return {id:pixId};},
    async get(){return pixRemote;}, async cancel(){throw new Error("not used");}
  };
  await assert.rejects(()=>applyLiveRemote(p,pixRemote,config,pixId));
  await assert.rejects(()=>applyLiveRemote(p,{...pixRemote,transactions:{payments:[{...payment,payment_method:{...method,ticket_url:"https://www.mercadopago.com.br/sandbox/payments/1/ticket"}}]}},pixConfig,pixId));
  const pixOpened=await resumeLiveOrder(p,direct.order,pixConfig,pixProvider,true);
  assert.equal("pix" in pixOpened && pixOpened.pix?.code,method.qr_code);
  assert.equal("checkoutUrl" in pixOpened,false);
  const pixLinked=await p.order.findUniqueOrThrow({where:{id:d4.id},include:{items:true}});
  assert.equal(pixLinked.mpPreferenceId,pixId);
  assert.equal(pixLinked.addressSnapshot.includes(method.qr_code),false);
  const pixAgain=await resumeLiveOrder(p,pixLinked,pixConfig,pixProvider,true);
  assert.ok("pix" in pixAgain && pixAgain.pix);
  assert.equal(createdPix,1);
  assert.equal(await stock(),2);
  pixRemote={...pixRemote,status:"processed",status_detail:"accredited",total_paid_amount:"120.00",last_updated_date:new Date(++now).toISOString(),
    transactions:{payments:[{...payment,status:"processed",status_detail:"accredited",paid_amount:"120.00",payment_method:{id:"pix",type:"bank_transfer"}}]}};
  const approvedPix=await applyLiveRemote(p,pixRemote,pixConfig,pixId);
  assert.equal(approvedPix?.paymentStatus,"APROVADO");
  await applyLiveRemote(p,pixRemote,pixConfig,pixId);
  assert.equal(await stock(),2);
  console.log("4. Pix direto: sandbox recusado, mesmo QR recuperado, aprovação automática, duas integrações isoladas.");

  failCreate=false;
  const d5=draft(users[1],"legacy-canceled-pix",1);
  const oldPix=await reserve(d5,users[1]);
  assert.equal(await stock(),1);
  await resumeLiveOrder(p,oldPix.order,config,provider,true);
  const oldLinked=await p.order.findUniqueOrThrow({where:{id:d5.id},include:{items:true}});
  const oldRid=oldLinked.mpPreferenceId!;
  const canceled=update(oldRid,{status:"canceled",status_detail:"canceled",total_paid_amount:undefined,
    transactions:{payments:[{id:"PAYLEGACYCANCEL001",status:"canceled",status_detail:"canceled_transaction",amount:"120",payment_method:{id:"pix",type:"bank_transfer"}}]}});
  const oldSnapshot=JSON.parse(oldLinked.addressSnapshot);
  oldSnapshot._mp.lastUpdated=Date.parse(String(canceled.last_updated_date));
  oldSnapshot._mp.lastDecision="REVIEW";
  oldSnapshot._mp.review=true;
  await p.order.update({where:{id:d5.id},data:{addressSnapshot:JSON.stringify(oldSnapshot)}});
  assert.equal((await applyLiveRemote(p,canceled,config,oldRid))?.status,"CANCELADO");
  assert.equal(await stock(),2);
  assert.equal((await applyLiveRemote(p,canceled,config,oldRid))?.paymentStatus,"CANCELADO");
  assert.equal(await stock(),2);
  console.log("5. Pix antigo cancelado: recupera REVIEW da mesma versao e restitui exatamente uma unidade.");
  // Reproduce 1009 and 1010 without using their real identities or database.
  for (const [index, transactions] of [undefined, { payments: [] }].entries()) {
    const d6=draft(users[1], "unstarted-pro-"+index, 1);
    const before=await stock();
    const reserved=await reserve(d6,users[1]);
    await resumeLiveOrder(p,reserved.order,config,provider,true);
    const row=await p.order.findUniqueOrThrow({where:{id:d6.id}});
    const remoteId=row.mpPreferenceId!;
    const terminal=update(remoteId,{status:"canceled",status_detail:"canceled",total_paid_amount:undefined,transactions});
    const previous=JSON.parse(row.addressSnapshot);
    previous._mp.lastUpdated=Date.parse(String(terminal.last_updated_date));
    previous._mp.lastDecision="REVIEW"; previous._mp.review=true;
    await p.order.update({where:{id:d6.id},data:{addressSnapshot:JSON.stringify(previous)}});
    assert.equal(await stock(),before-1);
    const result=await applyLiveRemote(p,terminal,config,remoteId);
    assert.equal(result?.status,"CANCELADO"); assert.equal(result?.paymentStatus,"CANCELADO");
    assert.equal(result?.review,false); assert.equal(await stock(),before);
    await applyLiveRemote(p,terminal,config,remoteId);
    assert.equal(await stock(),before);
    assert.equal((await p.order.findUniqueOrThrow({where:{id:d4.id}})).paymentStatus,"APROVADO");
  }
  console.log("6. Checkout Pro cancelado sem transacao: recupera os dois formatos antigos e restitui cada reserva uma unica vez.");
  console.log("OK: checkout real validado com provedor FICTICIO. Nenhuma cobranca real ou dado da loja foi utilizado.");
}
main().catch(error=>{console.error(error); process.exitCode=1;}).finally(async()=>{
  await db?.$disconnect(); await second?.$disconnect();
  try { rmSync(dir,{recursive:true,force:true}); } catch { console.warn("Banco temporario nao removido."); }
});
