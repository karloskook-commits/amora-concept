import test from "node:test";
import assert from "node:assert/strict";
import { allowedAdminTransitions, type AdminOrderState } from "./admin-order-rules";

const pending: AdminOrderState = { status: "AGUARDANDO_PAGAMENTO", paymentStatus: "PENDENTE", stockReserved: true,
  mpPreferenceId: "ORD123456789LIVE", shippingProvider: "MELHOR_ENVIO" };

test("administrador nao pode aprovar ou cancelar uma reserva real manualmente", () => {
  assert.deepEqual(allowedAdminTransitions(pending), []);
  assert.deepEqual(allowedAdminTransitions({ ...pending, status: "PAGAMENTO_APROVADO" }), []);
  assert.deepEqual(allowedAdminTransitions({ ...pending, status: "TESTE", paymentStatus: "TESTE_APROVADO", stockReserved: false, mpPreferenceId: "ORDTST123456789" }), []);
});

test("pedido antigo sem cobranca e sem reserva pode ser descartado", () => {
  assert.deepEqual(allowedAdminTransitions({ ...pending, stockReserved: false, mpPreferenceId: null }), ["CANCELADO"]);
  assert.deepEqual(allowedAdminTransitions({ ...pending, stockReserved: true, mpPreferenceId: null }), []);
});

test("somente pagamento real confirmado habilita etapas logisticas", () => {
  const approved = { ...pending, status: "PAGAMENTO_APROVADO", paymentStatus: "APROVADO" };
  assert.deepEqual(allowedAdminTransitions(approved), ["EM_PREPARACAO"]);
  assert.deepEqual(allowedAdminTransitions({ ...approved, stockReserved: false }), []);
  assert.deepEqual(allowedAdminTransitions({ ...approved, mpPreferenceId: "ORDTST123456789" }), []);
  assert.deepEqual(allowedAdminTransitions({ ...approved, status: "EM_PREPARACAO" }), ["ENVIADO"]);
  assert.deepEqual(allowedAdminTransitions({ ...approved, status: "EM_PREPARACAO", shippingProvider: "RETIRADA" }), ["ENTREGUE"]);
  assert.deepEqual(allowedAdminTransitions({ ...approved, status: "ENTREGUE" }), []);
});
