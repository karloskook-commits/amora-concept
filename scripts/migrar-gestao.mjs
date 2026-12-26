// Run on the persistent disk before starting Next.js, never during build.
import { DatabaseSync } from "node:sqlite";
import { existsSync, mkdirSync, chmodSync, readdirSync, realpathSync } from "node:fs";
import { resolve, isAbsolute } from "node:path";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";

const SYNC = "20261226190217_sync_catalog";
const INIT = "20261120210246_init";

function prisma(...args) {
  const run = spawnSync(process.execPath, [resolve("node_modules/prisma/build/index.js"), ...args], {
    stdio: "inherit", env: process.env, timeout: 120_000
  });
  if (run.error || run.status !== 0) throw new Error("Prisma interrompeu a atualizacao: " + args.slice(0,2).join(" ") + ". Confira os logs antes de repetir.");
}

function check(db) {
  if (db.prepare("PRAGMA quick_check").all().some(row => Object.values(row)[0] !== "ok"))
    throw new Error("Banco SQLite requer verificacao de integridade.");
  if (db.prepare("PRAGMA foreign_key_check").all().length)
    throw new Error("Banco SQLite tem referencias inconsistentes. Atualizacao interrompida.");
}

function history(database) {
  const db = new DatabaseSync(database, { readOnly: true });
  try {
    check(db);
    const rows = db.prepare("SELECT migration_name, finished_at, rolled_back_at FROM _prisma_migrations").all();
    if (rows.some(r => r.finished_at == null && r.rolled_back_at == null))
      throw new Error("Ha uma migracao incompleta. Confira o historico antes de continuar.");
    return new Set(rows.filter(r => r.finished_at != null && r.rolled_back_at == null).map(r => r.migration_name));
  } finally { db.close(); }
}

function saveBackup(database, directory) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const path = resolve(directory, "antes-gestao-" + randomUUID() + ".db");
  const db = new DatabaseSync(database);
  try {
    db.exec("PRAGMA busy_timeout=10000");
    db.prepare("VACUUM INTO ?").run(path);
  } finally { db.close(); }
  chmodSync(path, 0o600);
  const copy = new DatabaseSync(path, { readOnly: true });
  try { check(copy); } finally { copy.close(); }
  console.log("Amora: backup privado validado antes das migracoes.");
}

export function migrateManagement(database, backupDirectory) {
  // The hosting startup already checks the mount, URL and environment. This
  // helper additionally refuses to target anything except the specified file.
  if (!isAbsolute(database) || !existsSync(database) ||
      realpathSync(database).replace(/\\/g, "/") !== database.replace(/\\/g, "/") ||
      process.env.DATABASE_URL !== "file:" + database.replace(/\\/g, "/"))
    throw new Error("Banco de dados ou DATABASE_URL diferente do destino autorizado.");
  const known = readdirSync(resolve("prisma/migrations"), { withFileTypes: true })
    .filter(e => e.isDirectory() && existsSync(resolve("prisma/migrations", e.name, "migration.sql")))
    .map(e => e.name).sort();
  const applied = history(database);
  if (!applied.has(INIT) || !known.includes(SYNC) || [...applied].some(name => !known.includes(name)))
    throw new Error("Historico de migracoes incompativel.");
  const pending = known.filter(name => !applied.has(name));
  if (!pending.length) return;
  // The previous hosting version already applied the Brand change outside
  // Prisma. Register it only after comparing the full existing schema to the
  // exact previous release. Any drift (exit code 2) stops startup.
  if (!applied.has(SYNC)) {
    if (applied.size !== 1 || !existsSync(resolve("prisma/catalog-baseline.prisma")))
      throw new Error("Nao foi possivel identificar inequivocamente o catalogo anterior.");
    prisma("migrate", "diff", "--from-config-datasource", "--to-schema", "prisma/catalog-baseline.prisma", "--script", "--exit-code");
  }
  saveBackup(database, backupDirectory);
  if (!applied.has(SYNC)) prisma("migrate", "resolve", "--applied", SYNC);
  prisma("migrate", "deploy");
  prisma("migrate", "diff", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--script", "--exit-code");
  const after = history(database);
  if (known.some(name => !after.has(name))) throw new Error("Migracoes pendentes apos atualizacao.");
  console.log("Amora: migracoes do Prisma concluidas e verificadas.");
}
