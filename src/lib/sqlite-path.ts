import { isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Prisma 6 interpreted relative SQLite URLs from the schema folder (prisma/).
 * Keep this behavior in both the CLI and the application after the migration.
 */
export function sqliteDatabasePath(value = process.env.DATABASE_URL, root = process.cwd()): string {
  const url = value?.trim();
  if (!url || !url.startsWith("file:")) {
    throw new Error("DATABASE_URL precisa apontar para um arquivo SQLite (file:...).");
  }
  if (url.includes("?") || url.includes("#") || url.includes("\0")) {
    throw new Error("DATABASE_URL SQLite com parâmetros ou fragmentos não é suportada por esta migração.");
  }
  if (url.startsWith("file://")) return fileURLToPath(url);
  const filename = url.slice(5);
  if (!filename || filename === ":memory:") throw new Error("Informe o arquivo SQLite existente.");
  return isAbsolute(filename) ? resolve(filename) : resolve(root, "prisma", filename);
}

export function sqliteCliUrl(value = process.env.DATABASE_URL, root = process.cwd()): string {
  return "file:" + sqliteDatabasePath(value, root).replace(/\\/g, "/");
}
