import test from "node:test";
import assert from "node:assert/strict";
import { expectedAccountMatches, sameAccount, cartStorageKey, accountMarker } from "./session-identity";

test("conta esperada e cookie precisam coincidir para iniciar compra", () => {
  assert.equal(expectedAccountMatches("a", "a"), true);
  assert.equal(expectedAccountMatches("a", "b"), false);
  assert.equal(expectedAccountMatches("guest", "b"), false);
  assert.equal(expectedAccountMatches("b", null), false);
  assert.equal(expectedAccountMatches(null, "a"), false);
  assert.equal(expectedAccountMatches(null, "a", false), true);
  assert.equal(expectedAccountMatches("a", "b", false), false);
  assert.equal(accountMarker(null), "guest");
});
test("troca de conta, papel ou logout nao pode continuar a sessao da aba", () => {
  const a = { id: "a", role: "CUSTOMER" };
  assert.equal(sameAccount(a, { ...a }), true);
  assert.equal(sameAccount(a, { id: "b", role: "CUSTOMER" }), false);
  assert.equal(sameAccount(a, { ...a, role: "ADMIN" }), false);
  assert.equal(sameAccount(a, null), false);
  assert.equal(sameAccount(null, a), false);
  assert.equal(sameAccount(null, null), true);
});
test("sacolas separadas entre cliente, administrador e visitante", () => {
  assert.notEqual(cartStorageKey("a"), cartStorageKey("b"));
  assert.notEqual(cartStorageKey("a"), cartStorageKey(null));
  assert.equal(cartStorageKey("a"), cartStorageKey("a"));
});
