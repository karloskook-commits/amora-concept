import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "@/generated/prisma/client";
import { sqliteDatabasePath } from "./sqlite-path";

/** Files already created by Prisma 6 contain millisecond timestamps. Do not
 * change their representation or open an accidentally-created empty database.
 */
export function createPrismaClient(options: { path?: string; readonly?: boolean } = {}) {
  const dbPath = options.path ?? sqliteDatabasePath();
  const adapter = new PrismaBetterSqlite3({
    url: dbPath,
    fileMustExist: true,
    readonly: options.readonly ?? false,
  }, { timestampFormat: "unixepoch-ms" });
  return new PrismaClient({ adapter });
}
