import { test } from "node:test";
import assert from "node:assert/strict";
import { cartHash, hash, localOption, matchQuote, normalizeName, normalizeStreetName, pickupOption, readQuote, signQuote, zipDigits, type QuoteClaim } from "./shipping-core";

const street = { cep: "69460-064", localidade: "Coari", uf: "AM", bairro: "Tauá-Mirim", logradouro: "Rua 2 de Dezembro" };
const item = { variantId: "v1", quantity: 1, unitCents: 12000, weightGrams: 300, heightCm: 4, widthCm: 25, lengthCm: 30 };
const secret = "a-test-secret-only-at-least-32-characters";
const now = 10000;
const claim: QuoteClaim = {
  userId: "u1", addressId: "a1", addressHash: hash(street), cartHash: cartHash([item]), configHash: "config1",
  option: localOption(street)!, expiresAt: now + 100,
};

test("retirada gratuita, e Tauá-Mirim gratuito com normalização de acentos", () => {
  assert.equal(pickupOption().priceCents, 0);
  assert.equal(localOption(street)?.priceCents, 0);
  assert.equal(localOption({ ...street, bairro: "TAUA MIRIM" })?.priceCents, 0);
  assert.equal(normalizeName("Tauá-Mirim"), "taua mirim");
});
test("taxa inicial de R$ 5 para outro bairro de Coari com CEP específico", () => {
  assert.equal(localOption({ ...street, bairro: "Outro bairro" })?.priceCents, 500);
});
test("não concede entrega local para outra cidade ou CEP genérico ou rural", () => {
  assert.equal(localOption({ ...street, localidade: "Manaus" }), null);
  assert.equal(localOption({ ...street, uf: "PA" }), null);
  assert.equal(localOption({ ...street, bairro: "" }), null);
  assert.equal(localOption({ ...street, logradouro: "" }), null);
  assert.equal(localOption({ ...street, bairro: "Zona rural" }), null);
});
test("CEP tem oito dígitos", () => {
  assert.equal(zipDigits("69460-064"), "69460064");
  assert.throws(() => zipDigits("69460-ABC"));
});
test("cotação assinada e alteração de valor detectada", () => {
  const token = signQuote(claim, secret);
  assert.deepEqual(readQuote(token, secret, now), claim);
  const [payload, signature] = token.split(".");
  const decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  decoded.option.priceCents = 1;
  const tampered = Buffer.from(JSON.stringify(decoded)).toString("base64url") + "." + signature;
  assert.throws(() => readQuote(tampered, secret, now));
});
test("cotação expirada ou assinada com outra chave é rejeitada", () => {
  const token = signQuote(claim, secret);
  assert.throws(() => readQuote(token, secret, claim.expiresAt));
  assert.throws(() => readQuote(token, secret + "-wrong", now));
});
test("mudança de cliente, endereço, quantidades, preços, medidas ou configuração invalida a cotação", () => {
  matchQuote(claim, claim);
  for (const changed of [
    { userId: "u2" }, { addressId: "a2" }, { addressHash: hash({ ...street, bairro: "Outro" }) },
    { cartHash: cartHash([{ ...item, quantity: 2 }]) }, { cartHash: cartHash([{ ...item, unitCents: 13000 }]) },
    { cartHash: cartHash([{ ...item, weightGrams: 400 }]) }, { configHash: "config2" },
  ]) assert.throws(() => matchQuote(claim, { ...claim, ...changed }));
  assert.equal(cartHash([item, { ...item, variantId: "v2" }]), cartHash([{ ...item, variantId: "v2" }, item]));
});

test("aceita abreviatura de avenida sem aceitar rua diferente", () => {
 assert.equal(normalizeStreetName("Av. Padre Agostinho Caballero Martin"), normalizeStreetName("Avenida Padre Agostinho Caballero Martin"));
 assert.notEqual(normalizeStreetName("Av. Dois"), normalizeStreetName("Rua Dois"));
});
