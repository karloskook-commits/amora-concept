import { test } from "node:test";
import assert from "node:assert/strict";
import { amount, idempotencyKey, localTestId, remoteMoneyCents, safeCheckoutUrl, testStatus, verifyTestOrder, type TestRemoteOrder } from "./mp-test-core";
const id = "ORDTST01KS5AJ6HTK2HRQ3XJ3C2JCKP9";
const local = "mp-test-example";
const order: TestRemoteOrder = {
  id, external_reference: local, currency: "BRL", country_code: "BRA", total_amount: "125.00",
  total_paid_amount: "0.00", status: "created", checkout_url: `https://www.mercadopago.com.br/checkout/v1/redirect?order_id=${id}`,
};
test("totais em centavos não usam arredondamentos do navegador", () => {
  assert.equal(amount(12501), "125.01");
  assert.equal(remoteMoneyCents("125.01"), 12501);
  assert.equal(remoteMoneyCents("12.345"), null);
  assert.throws(() => amount(-10));
});
test("idempotência estável e isolada por cliente", () => {
  assert.equal(localTestId("u1", "attempt"), localTestId("u1", "attempt"));
  assert.notEqual(localTestId("u1", "attempt"), localTestId("u2", "attempt"));
  assert.match(idempotencyKey(local), /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-a[\da-f]{3}-[\da-f]{12}$/);
});
test("verifica identidade, moeda, total e ambiente de teste", () => {
  verifyTestOrder(order, local, 12500);
  assert.throws(() => verifyTestOrder({...order,id:"ORD01ABCDEF01234567"}, local,12500));
  assert.throws(() => verifyTestOrder({...order,currency:"ARS"}, local,12500));
  assert.throws(() => verifyTestOrder(order,"another",12500));
  assert.throws(() => verifyTestOrder(order,local,100));
});
test("rejeita URL de pagamento falsa ou order diferente", () => {
  assert.equal(safeCheckoutUrl(order),order.checkout_url);
  assert.throws(() => safeCheckoutUrl({...order,checkout_url:"https://www.mercadopago.com.br.evil.test/checkout/v1/redirect?order_id="+id}));
  assert.throws(() => safeCheckoutUrl({...order,checkout_url:"https://www.mercadopago.com.br/checkout/v1/redirect?order_id=other"}));
});
test("só status acreditado com valor correto marca teste aprovado, nunca venda", () => {
  assert.equal(testStatus(order,12500),"TESTE_PENDENTE");
  assert.equal(testStatus({...order,status:"processed",status_detail:"accredited",total_paid_amount:"125.00"},12500),"TESTE_APROVADO");
  assert.equal(testStatus({...order,status:"processed",status_detail:"accredited",total_paid_amount:"1.00"},12500),"TESTE_VALOR_DIVERGENTE");
  assert.equal(testStatus({...order,status:"failed"},12500),"TESTE_FAILED");
});
