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
import {
  createReservedOrder, confirmVerifiedOrderPayment, releaseVerifiedUnpaidOrder,
  type ReservedOrderDraft,
} from "../src/lib/order-inventory";

const requireLocal = createRequire(import.meta.url);
const dir = mkdtempSync(join(tmpdir(), "amora-estoque-"));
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
  const legacy = await p.user.findUniqueOrThrow({ where: { id: "legacy-user" } });
  assert.equal(legacy.createdAt.getTime(), legacyMs);
  assert.equal(legacy.updatedAt.getTime(), legacyMs);
  await p.user.update({ where: { id: "legacy-user" }, data: { name: "Fixture alterada" } });
  const stored = await p.$queryRawUnsafe<{ kind: string }[]>(`SELECT typeof("updatedAt") AS kind FROM "User" WHERE "id" = 'legacy-user'`);
  assert.equal(stored[0]?.kind, "integer");
  console.log("Datas antigas em milissegundos: leitura e gravação compatíveis.");
  const [u1,u2] = await Promise.all([
    p.user.create({ data: { name: "Cliente A", email: "a@amora.invalid", passwordHash: "SIMULACAO-ISOLADA" } }),
    p.user.create({ data: { name: "Cliente B", email: "b@amora.invalid", passwordHash: "SIMULACAO-ISOLADA" } }),
  ]);
  const category = await p.category.create({ data: { name: "Teste", slug: "teste" } });
  const product = await p.product.create({ data: {
    name: "Scrub fictício", slug: "scrub-teste", description: "Somente no banco temporário",
    categoryId: category.id, gender: "feminino", sku: "TESTE-PROD",
    priceCents: 12000, saleCents: 12000,
  } });
  const variant = async (id: string, size: string, stock: number) => p.productVariant.create({ data: {
    id, productId: product.id, sku: "SKU-" + id, size, color: "Vinho", stock,
  } });
  // IDs have controlled lexical order so the multi-item rollback really
  // decrements an available variant before encountering an unavailable one.
  const a = await variant("a-estoque", "P", 5);
  const b = await variant("b-estoque", "M", 1);
  const z = await variant("z-estoque", "G", 0);
  const line = (v: typeof a, quantity: number) => ({
    variantId: v.id, sku: v.sku, productName: product.name, size: v.size,
    color: v.color, unitCents: 12000, quantity,
  });
  const draft = (id: string, items: ReservedOrderDraft["items"], userId = u1.id): ReservedOrderDraft => {
    const total = items.reduce((sum,item) => sum + item.unitCents * item.quantity, 0);
    return { id, userId, items, subtotalCents: total, totalCents: total, shippingCents: 0,
      shippingProvider: "RETIRADA", shippingName: "Retirada fictícia",
      shippingMinDays: 0, shippingMaxDays: 0, addressSnapshot: "{}" };
  };
  const stock = async (id: string) => (await p.productVariant.findUniqueOrThrow({ where: { id } })).stock;
  const exists = (id: string) => p.order.findUnique({ where: { id } });
  const reserve = (d: ReservedOrderDraft, client: PrismaClient = p) =>
    client.$transaction(tx => createReservedOrder(tx,d), txOptions);
  const bind = (id: string, remoteId: string) => p.order.update({
    where: { id }, data: { mpPreferenceId: remoteId },
  });

  // 1. Reservation decreases the number available while payment is pending.
  await reserve(draft("pedido-a",[line(a,2)]));
  assert.equal(await stock(a.id),3);
  console.log("1. Reserva de 2 unidades: estoque 5 -> 3.");

  // 2. Insufficient stock creates no order and consumes no extra stock.
  await assert.rejects(reserve(draft("pedido-sem-estoque",[line(a,4)])));
  assert.equal(await stock(a.id),3);
  assert.equal(await exists("pedido-sem-estoque"),null);
  console.log("2. Estoque insuficiente: compra bloqueada; estoque continua 3.");

  // 3. Rollback of a mixed cart: all decrements are undone.
  await assert.rejects(reserve(draft("pedido-parcial",[line(a,1),line(z,1)])));
  assert.equal(await stock(a.id),3);
  assert.equal(await stock(z.id),0);
  assert.equal(await exists("pedido-parcial"),null);
  console.log("3. Falha em uma variação: nenhuma baixa parcial.");

  // 4. Terminal cancellation restores exactly once.
  // THESE references and decisions are fictional; there is no API call.
  const cancelId = "ORDSIMULADO000A";
  await bind("pedido-a",cancelId);
  const canceled = { orderId: "pedido-a", providerOrderId: cancelId, reason: "EXPIRADO" as const };
  assert.equal((await p.$transaction(tx => releaseVerifiedUnpaidOrder(tx,canceled),txOptions)).changed,true);
  assert.equal(await stock(a.id),5);
  assert.equal((await p.$transaction(tx => releaseVerifiedUnpaidOrder(tx,canceled),txOptions)).changed,false);
  assert.equal(await stock(a.id),5);
  console.log("4. Expiração confirmada: estoque 3 -> 5; repetição não devolve novamente.");

  // 5. Payment approval does not subtract a second time.
  await reserve(draft("pedido-pago",[line(a,1)]));
  const paidId = "ORDSIMULADO000B";
  await bind("pedido-pago",paidId);
  assert.equal(await stock(a.id),4);
  const approval = { orderId: "pedido-pago", providerOrderId: paidId, paidCents: 12000 };
  await assert.rejects(p.$transaction(tx => confirmVerifiedOrderPayment(tx,{...approval, paidCents:1}),txOptions));
  await assert.rejects(p.$transaction(tx => confirmVerifiedOrderPayment(tx,{...approval, providerOrderId:"ORDTSTSIMULADO0"}),txOptions));
  assert.equal((await p.$transaction(tx => confirmVerifiedOrderPayment(tx,approval),txOptions)).changed,true);
  assert.equal((await p.$transaction(tx => confirmVerifiedOrderPayment(tx,approval),txOptions)).changed,false);
  assert.equal(await stock(a.id),4);
  assert.equal((await exists("pedido-pago"))?.paymentStatus,"APROVADO");
  await assert.rejects(p.$transaction(tx => releaseVerifiedUnpaidOrder(tx,{
    orderId:"pedido-pago",providerOrderId:paidId,reason:"CANCELADO",
  }),txOptions));
  assert.equal(await stock(a.id),4);
  console.log("5. Aprovação confirmada: estoque continua 4; repetição e estorno indevido bloqueados.");

  // 6. Concurrent attempts for the single unit, using two clients.
  const concurrent = await Promise.allSettled([
    reserve(draft("pedido-disputa-a",[line(b,1)],u1.id),p),
    reserve(draft("pedido-disputa-b",[line(b,1)],u2.id),q),
  ]);
  const wins = concurrent.filter(result => result.status === "fulfilled").length;
  assert.equal(wins,1,"Exatamente uma cliente deve conseguir a última unidade");
  assert.equal(await stock(b.id),0);
  assert.equal(await p.order.count({where:{id:{in:["pedido-disputa-a","pedido-disputa-b"]}}}),1);
  console.log("6. Última unidade disputada por 2 clientes: 1 reserva aprovada; 1 bloqueada; estoque 0.");
  console.log("OK: todos os cenários de estoque passaram no banco TEMPORÁRIO.");
}
main().catch(error => {
  console.error("Falha no teste:", error instanceof Error ? error.message : "Erro inesperado");
  process.exitCode = 1;
}).finally(async () => {
  await Promise.allSettled([db?.$disconnect(), second?.$disconnect()]);
  try { rmSync(dir,{recursive:true,force:true,maxRetries:3,retryDelay:200}); }
  catch { console.warn("Não foi possível apagar o banco temporário. Seus dados reais não foram alterados."); }
});
