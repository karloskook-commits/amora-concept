// Additive migration for the existing SQLite file, independent of the old Prisma
// migration history. Run before starting Next.js, not during the Render build.
import { DatabaseSync } from "node:sqlite";
import { chmodSync, existsSync, lstatSync, mkdirSync, realpathSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { randomUUID } from "node:crypto";

function columns(db, table) {
  return new Set(db.prepare('PRAGMA table_info("' + table + '")').all().map(row => row.name));
}
function check(db) {
  if (db.prepare("PRAGMA quick_check").all().some(r => Object.values(r)[0] !== "ok"))
    throw new Error("A verificacao de integridade do SQLite falhou.");
}
const key = sku => sku.trim().toUpperCase();

export function migrateBrands(database, backupDirectory) {
  if (!isAbsolute(database) || !existsSync(database) || !lstatSync(database).isFile())
    throw new Error("Banco SQLite existente nao encontrado.");
  const path = realpathSync(database);
  const db = new DatabaseSync(path);
  let transaction = false;
  try {
    db.exec("PRAGMA busy_timeout=10000; PRAGMA foreign_keys=ON;");
    check(db);
    const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r => r.name));
    for (const name of ["User", "Product", "ProductVariant", "Order", "OrderItem", "ProductImage", "Address"])
      if (!tables.has(name)) throw new Error("Banco nao corresponde a Amora Concept.");
    if (!columns(db,"Product").has("sku") || !columns(db,"Order").has("stockReserved"))
      throw new Error("Versao do banco incompativel.");
    const flags = [tables.has("Brand"), tables.has("SkuReservation"), columns(db,"Product").has("brandId")];
    if (flags.some(Boolean) && !flags.every(Boolean)) throw new Error("Migracao parcial detectada. Nao altere o banco.");
    const products = db.prepare('SELECT id, sku FROM "Product"').all();
    if (flags.every(Boolean)) {
      for (const row of products) {
        const saved = db.prepare('SELECT productId FROM "SkuReservation" WHERE code = ?').get(key(row.sku));
        if (saved?.productId !== row.id) throw new Error("Registro de SKU inconsistente. Nao altere o banco.");
      }
      return { changed: false };
    }
    // Legacy SKU spelling is untouched. Case-insensitive collisions must be
    // resolved by the owner rather than silently reassigning either product.
    const keys = new Set();
    for (const row of products) {
      const code = key(row.sku);
      if (!code || keys.has(code)) throw new Error("SKUs antigos vazios ou duplicados ignorando maiusculas. Migracao interrompida.");
      keys.add(code);
    }
    mkdirSync(backupDirectory, { recursive: true, mode: 0o700 });
    const backup = resolve(backupDirectory, "antes-marcas-" + randomUUID() + ".db");
    db.prepare("VACUUM INTO ?").run(backup);
    chmodSync(backup, 0o600);
    const copy = new DatabaseSync(backup, { readOnly: true });
    try { check(copy); } finally { copy.close(); }

    db.exec("BEGIN IMMEDIATE");
    transaction = true;
    db.exec(`
      CREATE TABLE "Brand" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "name" TEXT NOT NULL,
        "normalizedName" TEXT NOT NULL,
        "prefix" TEXT NOT NULL,
        "nextNumber" INTEGER NOT NULL DEFAULT 1
      );
      CREATE UNIQUE INDEX "Brand_normalizedName_key" ON "Brand"("normalizedName");
      CREATE UNIQUE INDEX "Brand_prefix_key" ON "Brand"("prefix");
      CREATE TABLE "SkuReservation" (
        "code" TEXT NOT NULL PRIMARY KEY,
        "productId" TEXT NOT NULL
      );
      CREATE INDEX "SkuReservation_productId_idx" ON "SkuReservation"("productId");
      ALTER TABLE "Product" ADD COLUMN "brandId" TEXT REFERENCES "Brand"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
      CREATE INDEX "Product_brandId_idx" ON "Product"("brandId");
    `);
    const insert = db.prepare('INSERT INTO "SkuReservation" (code, productId) VALUES (?, ?)');
    for (const row of db.prepare('SELECT id, sku FROM "Product"').all()) insert.run(key(row.sku), row.id);
    check(db);
    db.exec("COMMIT");
    transaction = false;
    return { changed: true, backup };
  } catch (error) {
    if (transaction) db.exec("ROLLBACK");
    throw error;
  } finally { db.close(); }
}
