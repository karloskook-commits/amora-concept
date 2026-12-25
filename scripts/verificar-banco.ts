/** Read-only smoke test. Prints counts only (no personal data or secrets). */
import "dotenv/config";
import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { createPrismaClient } from "../src/lib/prisma-factory";
import { sqliteDatabasePath } from "../src/lib/sqlite-path";

async function main() {
  const expected = realpathSync(sqliteDatabasePath());
  const client = createPrismaClient({ readonly: true });
  try {
    const paths = await client.$queryRawUnsafe<{ name: string; file: string }[]>("PRAGMA database_list");
    const mainDb = paths.find(p => p.name === "main")?.file;
    assert.ok(mainDb && realpathSync(mainDb) === expected, "Caminho SQLite inesperado");
    const check = await client.$queryRawUnsafe<Record<string, string>[]>("PRAGMA quick_check");
    assert.deepEqual(check.map(row => Object.values(row)[0]), ["ok"], "Verificação SQLite falhou");
    const [users, products, variants, orders, addresses, favorites, items] = await Promise.all([
      client.user.count(), client.product.count(), client.productVariant.count(),
      client.order.count(), client.address.count(), client.favorite.count(), client.orderItem.count(),
    ]);
    console.log(JSON.stringify({ users, products, variants, orders, addresses, favorites, items }));
    const date = await client.user.findFirst({ select: { createdAt: true, updatedAt: true } });
    if (date) assert.ok(Number.isFinite(date.createdAt.getTime()) && Number.isFinite(date.updatedAt.getTime()), "Datas do banco não foram interpretadas corretamente");
    const orderDate = await client.order.findFirst({ select: { createdAt: true, updatedAt: true } });
    if (orderDate) assert.ok(Number.isFinite(orderDate.createdAt.getTime()) && Number.isFinite(orderDate.updatedAt.getTime()), "Datas dos pedidos não foram interpretadas corretamente");
    console.log("OK: banco SQLite existente, integridade e datas verificadas. Nenhum dado modificado.");
  } finally { await client.$disconnect(); }
}
main().catch(error => { console.error("Falha na verificação:", error instanceof Error ? error.message : "Erro inesperado"); process.exitCode = 1; });
