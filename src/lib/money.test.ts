import test from "node:test";
import assert from "node:assert/strict";
import { money, toCents } from "./money";
test("converte preço brasileiro para centavos", () => { assert.equal(toCents("129,90"), 12990); });
test("formata centavos como real", () => { assert.match(money(12990), /129,90/); });
test("rejeita preço inválido", () => { assert.throws(() => toCents("abc")); });
