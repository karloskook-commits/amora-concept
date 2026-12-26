import "dotenv/config";
import { homedir } from "node:os";
import { join } from "node:path";
import { sqliteDatabasePath } from "../src/lib/sqlite-path";
import { migrateBrands } from "./migrar-marcas.mjs";

try {
  if (process.env.AMORA_HOSTED === "true") throw new Error("Na hospedagem a migracao e executada pelo start.");
  const result = migrateBrands(sqliteDatabasePath(), join(homedir(), "amora-backups-marcas"));
  console.log(result.changed ? "Migracao aditiva concluida. Backup privado: " + result.backup : "Banco ja atualizado.");
} catch (error) {
  console.error(error instanceof Error ? error.message : "Falha na migracao.");
  process.exitCode = 1;
}
