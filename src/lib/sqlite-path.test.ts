import assert from "node:assert/strict";
import { test } from "node:test";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { sqliteCliUrl, sqliteDatabasePath } from "./sqlite-path";

test("preserva caminho relativo de Prisma 6 na pasta prisma", () => {
  const root = resolve("amora-test");
  const expected = resolve(root, "prisma", "dev.db");
  assert.equal(sqliteDatabasePath("file:./dev.db", root), expected);
  assert.equal(sqliteCliUrl("file:./dev.db", root), "file:" + expected.replace(/\\/g, "/"));
  assert.equal(sqliteDatabasePath(pathToFileURL(expected).href, root), expected);
  assert.equal(sqliteDatabasePath("file:" + expected, root), expected);
});
test("não aceita URL de produção externa ou SQLite em memória", () => {
  for (const url of ["", "postgresql://localhost/db", "file::memory:", "file:./dev.db?mode=ro"])
    assert.throws(() => sqliteDatabasePath(url));
});
