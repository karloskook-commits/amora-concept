import test from "node:test";
import assert from "node:assert/strict";
import { localLiveId, verifyLiveOrder, liveCheckoutUrl, liveDecision } from "./mp-live-core";
import { localTestId } from "./mp-test-core";

const localId = localLiveId("customer-1", "attempt-1");
const id = "ORD01TESTFIXTURELIVE";
const expected = { localId, totalCents: 3590, sellerId: "123456789", applicationId: "987654321", remoteId: id };
const remote = {
  id, external_reference: localId, type: "online", processing_mode: "manual",
  user_id: "123456789", integration_data: { application_id: "987654321" },
  currency: "BRL", country_code: "BRA", total_amount: "35.90", total_paid_amount: "0.00",
  status: "created", status_detail: "created",
  checkout_url: "https://www.mercadopago.com.br/checkout/v1/redirect?order_id=" + id,
};

test("referencia local real tem namespace separado e e deterministica", () => {
  assert.match(localId, /^mp-live-[0-9a-f]{32}$/);
  assert.equal(localId, localLiveId("customer-1", "attempt-1"));
  assert.notEqual(localId, localLiveId("customer-2", "attempt-1"));
  assert.notEqual(localId, localTestId("customer-1", "attempt-1"));
});

test("confere vendedor, aplicacao, moeda, valor e os dois identificadores", () => {
  assert.equal(verifyLiveOrder(remote, expected).id, id);
  for (const patch of [
    { id: "ORDTST123456789" }, { id: "ORD123456789OTHER" },
    { user_id: "111" }, { integration_data: {} }, { integration_data: { application_id: "111" } },
    { currency: "USD" }, { country_code: "ARG" }, { external_reference: "mp-test-other" },
    { total_amount: "35.91" }, { type: "qr" }, { processing_mode: "automatic" }
  ]) {
    assert.throws(() => verifyLiveOrder({ ...remote, ...patch }, expected));
  }
});

test("somente o checkout HTTPS oficial associado ao pedido e aceito", () => {
  assert.equal(liveCheckoutUrl(remote, expected), remote.checkout_url);
  for (const url of [
    "http://www.mercadopago.com.br/checkout/v1/redirect?order_id=" + id,
    "https://www.mercadopago.com.br.invalid/checkout/v1/redirect?order_id=" + id,
    "https://www.mercadopago.com.br/checkout/v1/redirect?order_id=OUTRO",
    remote.checkout_url + "&order_id=OUTRO"
  ]) {
    assert.throws(() => liveCheckoutUrl({ ...remote, checkout_url: url }, expected));
  }
});

test("aprovacao exige o valor integral realmente acreditado", () => {
  assert.equal(liveDecision({ ...remote, status: "processed", status_detail: "accredited", total_paid_amount: "35.90" }, expected), "APPROVE");
  for (const paid of ["0.00", "35.89", "35.91", undefined]) {
    assert.equal(liveDecision({ ...remote, status: "processed", status_detail: "accredited", total_paid_amount: paid }, expected), "REVIEW");
  }
});

test("estoque nao retorna em falha, reembolso ou pagamento em analise", () => {
  assert.equal(liveDecision(remote, expected), "PENDING");
  assert.equal(liveDecision({ ...remote, status: "processing" }, expected), "PENDING");
  assert.equal(liveDecision({ ...remote, status: "failed", status_detail: "insufficient_amount" }, expected), "REVIEW");
  assert.equal(liveDecision({ ...remote, status: "refunded", status_detail: "refunded" }, expected), "REVIEW");
  assert.equal(liveDecision({ ...remote, status: "canceled", status_detail: "canceled" }, expected), "RELEASE_CANCELED");
  assert.equal(liveDecision({ ...remote, status: "canceled", status_detail: "canceled", total_paid_amount: "1.00" }, expected), "REVIEW");
});

test("expiracao verificavel sem pagamento libera reserva", () => {
  assert.equal(liveDecision({ ...remote, status: "expired", status_detail: "expired" }, expected), "RELEASE_EXPIRED");
  assert.equal(liveDecision({ ...remote, status: "expired", status_detail: "expired", total_paid_amount: "1.00" }, expected), "REVIEW");
});

test("order criada sem os campos opcionais e pendente e pode abrir checkout", () => {
  const { status_detail: _detail, total_paid_amount: _paid, ...created } = remote;
  assert.equal(liveDecision(created, expected), "PENDING");
  assert.equal(liveCheckoutUrl(created, expected), remote.checkout_url);
  assert.equal(liveDecision({ ...created, transactions: { payments: [] } }, expected), "PENDING");
  for (const patch of [
    { total_paid_amount: "1.00" },
    { total_paid_amount: null },
    { total_paid_amount: "malformado" },
    { status_detail: "accredited" },
    { transactions: { payments: [{ status: "processed" }] } },
    { status: "processed", status_detail: "accredited" },
    { status: "canceled", status_detail: "unknown" },
    { status: "expired", status_detail: "expired" },
  ]) assert.equal(liveDecision({ ...created, ...patch }, expected), "REVIEW");
});

const waitingPayment = { status: "action_required", status_detail: "waiting_transfer",
  amount: "35.90", payment_method: { id: "pix" } };
const waitingPix = { ...remote, status: "action_required", status_detail: "waiting_transfer",
  total_paid_amount: undefined, transactions: { payments: [waitingPayment] } };

test("Pix gerado aguardando transferencia com valores pagos ausentes e pendente", () => {
  assert.equal(liveDecision(waitingPix, expected), "PENDING");
  assert.equal(liveDecision({ ...waitingPix, total_paid_amount: "0.00",
    transactions: { payments: [{ ...waitingPayment, paid_amount: "0" }] } }, expected), "PENDING");
});

test("Pix pendente exige tentativa coerente e nenhum valor pago", () => {
  for (const patch of [
    { transactions: undefined }, { transactions: { payments: [] } },
    { transactions: { payments: [waitingPayment, waitingPayment] } },
    { total_paid_amount: "1.00" }, { total_paid_amount: null }, { total_paid_amount: "-1" },
    { transactions: { payments: [null] } },
  ]) assert.equal(liveDecision({ ...waitingPix, ...patch }, expected), "REVIEW");
  for (const patch of [
    { amount: "35.89" }, { paid_amount: "1.00" }, { paid_amount: null }, { paid_amount: "-1" },
    { payment_method: { id: "visa" } }, { payment_method: { id: "pix", type: "credit_card" } },
    { status: "processed" }, { status_detail: "accredited" },
  ]) assert.equal(liveDecision({ ...waitingPix, total_paid_amount: "0.00",
    transactions: { payments: [{ ...waitingPayment, ...patch }] } }, expected), "REVIEW");
});

test("campos de Pix pendente nunca autorizam venda ou devolucao de estoque", () => {
  for (const terminal of [
    { status: "processed", status_detail: "accredited" },
    { status: "canceled", status_detail: "canceled" },
    { status: "expired", status_detail: "expired" },
  ]) assert.equal(liveDecision({ ...waitingPix, ...terminal }, expected), "REVIEW");
});

const canceledPixPayment = {
  id: "PAYCANCELEDFIXTURE001", amount: "35.90",
  status: "canceled", status_detail: "canceled_transaction",
  payment_method: { id: "pix", type: "bank_transfer" },
};
const canceledPixRemote = { ...remote, status: "canceled", status_detail: "canceled",
  total_paid_amount: undefined, transactions: { payments: [canceledPixPayment] } };

test("cancelamento terminal do Pix Pro sem total pago documentado encerra a reserva", () => {
  assert.equal(liveDecision(canceledPixRemote, expected), "RELEASE_CANCELED");
  assert.equal(liveDecision({ ...canceledPixRemote, status_detail: "canceled_transaction" }, expected), "RELEASE_CANCELED");
  assert.equal(liveDecision({ ...canceledPixRemote, total_paid_amount: "0.00",
    transactions: { payments: [{ ...canceledPixPayment, paid_amount: "0" }] } }, expected), "RELEASE_CANCELED");
});

test("cancelamento Pix sem valor pago exige uma única transação terminal correspondente", () => {
  for (const patch of [
    { transactions: null },
    { transactions: { payments: null } },
    { transactions: { payments: [canceledPixPayment, canceledPixPayment] } },
    { status: "refunded" }, { status_detail: "waiting_transfer" },
    { total_paid_amount: "20.00" }, { total_paid_amount: null },
    { total_confirmed_amount: "35.90" }, { total_refunded_amount: "35.90" },
    { refunds: [{ amount: "35.90" }] },
  ]) assert.equal(liveDecision({ ...canceledPixRemote, ...patch }, expected), "REVIEW");
  for (const patch of [
    { status: "processed" }, { status_detail: "accredited" },
    { status_detail: "waiting_transfer" }, { amount: "35.89" },
    { paid_amount: "1.00" }, { paid_amount: null },
    { confirmed_amount: "35.90" }, { refunded_amount: "35.90" },
    { payment_method: { id: "visa", type: "credit_card" } },
  ]) assert.equal(liveDecision({ ...canceledPixRemote, transactions: { payments: [{...canceledPixPayment, ...patch}] } }, expected), "REVIEW");
  assert.equal(liveDecision({ ...canceledPixRemote, total_paid_amount: "0.00",
    transactions: { payments: [{...canceledPixPayment, paid_amount: "1.00"}] } }, expected), "REVIEW");
});


test("Pro cancelado antes de iniciar transacoes: retorna estoque mesmo sem valor pago", () => {
  const canceled = { ...remote, status: "canceled", status_detail: "canceled", total_paid_amount: undefined };
  for (const transactions of [undefined, {}, { payments: [] }]) {
    assert.equal(liveDecision({ ...canceled, transactions }, expected), "RELEASE_CANCELED");
  }
  for (const patch of [
    { status_detail: undefined }, { status_detail: "canceled_transaction" },
    { status: "created" }, { status: "refunded" },
    { transactions: null }, { transactions: [] }, { transactions: { payments: null } },
    { transactions: { payments: [{ status: "processed", paid_amount: "35.90" }] } },
    { transactions: { refunds: [{}] } }, { refunds: [{}] }, { chargebacks: [{}] },
    { total_paid_amount: "0.01" }, { total_paid_amount: null },
    { total_confirmed_amount: "0.01" }, { total_refunded_amount: "0.01" }, { total_captured_amount: "0.01" },
  ]) {
    if (patch.status === "created") { assert.equal(liveDecision({ ...canceled, ...patch }, expected), "REVIEW"); continue; }
    assert.equal(liveDecision({ ...canceled, ...patch }, expected), "REVIEW");
  }
  assert.equal(liveDecision({ ...canceled, total_paid_amount: "0.00", transactions: { payments: [{ status: "processed" }] } }, expected), "REVIEW");
  assert.throws(() => liveDecision({ ...canceled, total_amount: "0.01" }, expected));
});
