import test from "node:test";
import assert from "node:assert/strict";
import { brandPrefix, formatBrandSku, normalizeBrand, skuKey } from "./brand-codes";
test("marca reconhece maiusculas, acentos e espacos", () => {
  assert.equal(normalizeBrand("  Ámora   Concept "), normalizeBrand("amora concept"));
  assert.equal(brandPrefix("Amora Concept"), "AMO");
  assert.equal(brandPrefix("Nike"), "NIK");
  assert.equal(brandPrefix("H&M"), "HM");
});
test("SKU canonico ignora caixa e sequencia e legivel", () => {
  assert.equal(skuKey(" amo-0001 "), "AMO-0001");
  assert.equal(formatBrandSku("AMO", 1), "AMO-0001");
  assert.equal(formatBrandSku("NIK", 100), "NIK-0100");
});
