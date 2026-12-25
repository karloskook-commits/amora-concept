import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { verifyWebhookSignature, webhookSignature } from "./mp-webhook-test-core";

const secret = "abcdef0123456789".repeat(4);
const now = 1798200000000;
const dataId = "ORDTST123456789ABC";
const requestId = "local-request";
const ts = String(now);
const hash = createHmac("sha256", secret)
  .update("id:ordtst123456789abc;request-id:local-request;ts:1798200000000;")
  .digest("hex");
const input = { secret, now, dataId, requestId, signature: `ts=${ts},v1=${hash}` };

test("manifesto alfanumérico em minúsculas e HMAC correto", () => {
  assert.equal(webhookSignature(secret, dataId, requestId, ts), hash);
  assert.equal(verifyWebhookSignature(input), true);
});
test("timestamps em segundos válidos", () => {
  const t = String(now / 1000);
  assert.equal(verifyWebhookSignature({ ...input, signature: `ts=${t},v1=${webhookSignature(secret,dataId,requestId,t)}` }), true);
});
test("rejeita assinatura, ID, request-id ou segredo adulterados", () => {
  for (const override of [
    { signature: `ts=${ts},v1=${"0".repeat(64)}` },
    { dataId: dataId + "1" }, { requestId: "other" }, { secret: "0".repeat(64) },
  ]) assert.equal(verifyWebhookSignature({ ...input, ...override }), false);
});
test("rejeita parâmetros ausentes, ambíguos, malformados e segredo vazio", () => {
  for (const override of [
    { requestId: null }, { signature: null }, { dataId: "" }, { secret: "" },
    { signature: `ts=${ts},v1=${hash},v1=${hash}` }, { signature: "ts=123,v1=xyz" },
  ]) assert.equal(verifyWebhookSignature({ ...input, ...override }), false);
});
test("rejeita assinaturas antigas e futuras fora da tolerância", () => {
  assert.equal(verifyWebhookSignature({ ...input, now: now + 301000 }), false);
  assert.equal(verifyWebhookSignature({ ...input, now: now - 301000 }), false);
});
