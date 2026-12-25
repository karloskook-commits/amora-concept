import test from "node:test";
import assert from "node:assert/strict";
import { normalizeStockLines, validRealOrderReference, isPaidOrderStatus, validCancellationReason } from "./inventory-rules";

const line = { variantId: "a", sku: "am-a", quantity: 1 };
test("valida quantidades positivas e organiza os IDs", () => {
  assert.deepEqual(normalizeStockLines([{ ...line, variantId: "b" }, line]).map(l => l.variantId), ["a","b"]);
});
test("bloqueia linhas invÃ¡lidas e duplicadas", () => {
  for (const invalid of [[], [line,line], [{...line,quantity:0}], [{...line,quantity:-1}], [{...line,quantity:1.1}], [{...line,quantity:NaN}], [{...line,variantId:null}], [{...line,sku:""}]]) {
    assert.throws(() => normalizeStockLines<{ variantId: string | null; sku: string; quantity: number }>(invalid));
  }
});
test("nÃ£o confunde referÃªncia sandbox com real", () => {
  assert.equal(validRealOrderReference("ORDABCDEFGHIJK"), true);
  assert.equal(validRealOrderReference("ORDTSTABCDEFGHIJK"), false);
  assert.equal(validRealOrderReference(""), false);
});
test("estados pagos nÃ£o incluem teste ou cancelamento", () => {
  assert.equal(isPaidOrderStatus("PAGAMENTO_APROVADO"), true);
  assert.equal(isPaidOrderStatus("ENTREGUE"), true);
  assert.equal(isPaidOrderStatus("TESTE"), false);
  assert.equal(isPaidOrderStatus("CANCELADO"), false);
});
test("aceita somente razÃµes terminais de cancelamento", () => {
  assert.equal(validCancellationReason("EXPIRADO"), true);
  assert.equal(validCancellationReason("RECUSADO"), true);
  assert.equal(validCancellationReason("APROVADO"), false);
  assert.equal(validCancellationReason("PENDENTE"), false);
});

