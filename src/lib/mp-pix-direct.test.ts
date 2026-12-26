import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { LIVE_ORIGIN, pixConfig, pixCheckoutEnabled, orderChannel } from "./mp-live-config";
import { localLiveId, liveDecision, verifyLiveOrder, pixDetails } from "./mp-live-core";
import { buildPixPayload, buildLivePayload } from "./mp-live-provider";
const token = "APP_USR-direct-fake-production";
const env = {
  NODE_ENV: "production", APP_URL: LIVE_ORIGIN,
  MERCADO_PAGO_LIVE_SELLER_ID: "1234", MERCADO_PAGO_LIVE_APPLICATION_ID: "123",
  MERCADO_PAGO_PIX_APPLICATION_ID: "456", MERCADO_PAGO_PIX_ACCESS_TOKEN: token,
  MERCADO_PAGO_PIX_WEBHOOK_SECRET: "fake-separate-pix-secret-32-chars-abcdefgh",
  MERCADO_PAGO_PIX_TEST_TOKEN_SHA256: createHash("sha256").update("APP_USR-direct-fake-test").digest("hex"),
  MERCADO_PAGO_PIX_ENABLED: "true", MERCADO_PAGO_PIX_WEBHOOK_READY: "true",
};
test("Pix direto exige aplicação e credenciais próprias, hash de teste e webhook pronto", () => {
  assert.ok(pixConfig(env)); assert.ok(pixCheckoutEnabled(env));
  assert.equal(pixCheckoutEnabled({...env,MERCADO_PAGO_PIX_WEBHOOK_READY:"false"}),false);
  assert.ok(pixConfig({...env,MERCADO_PAGO_PIX_ENABLED:"false"}));
  for(const patch of [
    {MERCADO_PAGO_PIX_TEST_TOKEN_SHA256:""},
    {MERCADO_PAGO_PIX_TEST_TOKEN_SHA256:createHash("sha256").update(token).digest("hex")},
    {MERCADO_PAGO_LIVE_ACCESS_TOKEN:token},
    {MERCADO_PAGO_PIX_APPLICATION_ID:"123"},
    {MERCADO_PAGO_LIVE_WEBHOOK_SECRET:env.MERCADO_PAGO_PIX_WEBHOOK_SECRET},
    {APP_URL:"https://other.invalid"},
  ]) assert.equal(pixConfig({...env,...patch}),null);
  assert.equal(orderChannel("{}"),"pro");
  assert.equal(orderChannel('{"_mp":{"channel":"pix"}}'),"pix");
  assert.throws(()=>orderChannel('{"_mp":{"channel":"other"}}'));
});
const localId = localLiveId("customer","attempt");
const expected = { localId, totalCents: 5000, sellerId:"1234", applicationId:"456", channel:"pix" as const, remoteId:"ORDDIRECTFAKE001" };
const method = { id:"pix",type:"bank_transfer",ticket_url:"https://www.mercadopago.com.br/payments/123456/ticket?hash=fixture",
  qr_code:"000201FAKEPIXNOTPAYABLE000000000000000000000000",qr_code_base64:"iVBORw0KGgoAAAANSUhEUgAAAAA=" };
const payment = { id:"PAYDIRECTFAKE001",amount:"50.00",status:"action_required",status_detail:"waiting_transfer",payment_method:method };
const remote = { id:expected.remoteId, external_reference:localId, type:"online",processing_mode:"automatic",
  country_code:"BRA",user_id:"1234",integration_data:{application_id:"456"},total_amount:"50.00",
  status:"action_required", status_detail:"waiting_transfer", transactions:{payments:[payment]} };
const withPayment = (patch:object) => ({...remote,transactions:{payments:[{...payment,...patch}]}});
test("Pix pendente com QR e código; rejeita sandbox, identidade divergente e múltiplas transações",()=>{
  assert.equal(liveDecision(remote,expected),"PENDING");
  assert.equal(pixDetails(remote,5000)?.code,method.qr_code);
  for(const r of [
    {...remote,live_mode:false},{...remote,user_id:"555"},{...remote,processing_mode:"manual"},
    {...remote,currency:"USD"},{...remote,transactions:{payments:[payment,payment]}},
    withPayment({amount:"49.99"}),withPayment({payment_method:{...method,ticket_url:"https://www.mercadopago.com.br/sandbox/payments/1/ticket"}}),
    withPayment({payment_method:{...method,ticket_url:"https://evil.invalid/payments/1/ticket"}}),
  ]) assert.throws(()=>verifyLiveOrder(r,expected));
  assert.equal(pixDetails(withPayment({date_of_expiration:"2023-01-01T00:00:00Z"}),5000),undefined);
});
test("Pix só confirma pagamento integral acreditado; expiração sem comprovação não repõe",()=>{
  const paid = {...withPayment({status:"processed",status_detail:"accredited",paid_amount:"50.00"}),
    status:"processed",status_detail:"accredited",total_paid_amount:"50.00"};
  assert.equal(liveDecision(paid,expected),"APPROVE");
  assert.equal(liveDecision({...paid,total_paid_amount:"49.99"},expected),"REVIEW");
  assert.equal(liveDecision({...paid,transactions:{payments:[{...payment,status:"processed",status_detail:"accredited",paid_amount:"49.99"}]}},expected),"REVIEW");
  assert.equal(pixDetails(paid,5000),undefined);
  const expired = {...withPayment({status:"failed",status_detail:"expired",paid_amount:"0.00"}),status:"failed",status_detail:"expired",total_paid_amount:"0.00"};
  assert.equal(liveDecision(expired,expected),"RELEASE_EXPIRED");
  assert.equal(liveDecision({...expired,total_paid_amount:undefined},expected),"REVIEW");
  assert.equal(liveDecision({...expired,status:"refunded"},expected),"REVIEW");
});
test("payload Pix automático não contém credencial, cartão ou dados de sandbox",()=>{
  const d = {id:localId,number:100,email:"buyer@example.invalid",totalCents:5000,shippingCents:500,
    items:[{productName:"Peça",quantity:1,unitCents:4500}]};
  const p = buildPixPayload(d,LIVE_ORIGIN);
  assert.equal(p.processing_mode,"automatic");
  assert.equal(p.transactions.payments[0].amount,"50.00");
  assert.deepEqual(p.transactions.payments[0].payment_method,{id:"pix",type:"bank_transfer"});
  assert.equal("config" in p,false);
  assert.equal("first_name" in p.payer,false);
  assert.throws(()=>buildPixPayload({...d,totalCents:4999},LIVE_ORIGIN));
  assert.deepEqual(buildLivePayload({...d,excludePix:true},LIVE_ORIGIN).config.payment_method?.not_allowed_types,["bank_transfer"]);
});

test("Pix direto cancelado em ambos os níveis dispensa campos de valor omitidos, nunca aceita valor pago", () => {
  const canceled = { ...remote, status: "canceled", status_detail: "canceled", transactions: {
    payments: [{ ...payment, status: "canceled", status_detail: "canceled_transaction" }]
  } };
  assert.equal(liveDecision(canceled, expected), "RELEASE_CANCELED");
  assert.equal(liveDecision({ ...canceled, total_paid_amount: "50.00" }, expected), "REVIEW");
  assert.equal(liveDecision({ ...canceled, transactions: { payments: [{ ...canceled.transactions.payments[0], confirmed_amount: "50.00" }] } }, expected), "REVIEW");
});
