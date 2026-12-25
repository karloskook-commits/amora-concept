import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { storeShipping } from "./shipping-config";

export type QuoteOption = {
  provider: "RETIRADA" | "ENTREGA_LOCAL" | "MELHOR_ENVIO" | "MELHOR_ENVIO_TESTE";
  serviceName: string;
  priceCents: number;
  minDays: number;
  maxDays: number;
  serviceId: string;
};
export type PostalAddress = { cep: string; localidade: string; uf: string; bairro: string; logradouro: string };
export type ShippingItem = { variantId: string; quantity: number; unitCents: number; weightGrams: number; heightCm: number; widthCm: number; lengthCm: number };
export type QuoteClaim = { userId: string; addressId: string | null; addressHash: string; cartHash: string; configHash: string; option: QuoteOption; expiresAt: number };
export function normalizeName(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}
// Aceita abreviações usuais sem ignorar divergências no nome da rua.
export function normalizeStreetName(value: string) {
  return normalizeName(value).replace(/^av /, "avenida ").replace(/^r /, "rua ").replace(/^trav /, "travessa ").replace(/^rod /, "rodovia ").replace(/^al /, "alameda ");
}
export function zipDigits(value: string) {
  if (!/^\d{5}-?\d{3}$/.test(value.trim())) throw new Error("Informe um CEP válido com 8 dígitos.");
  return value.trim().replace("-", "");
}
export function hash(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
export function cartHash(items: ShippingItem[]) {
  return hash([...items].sort((a, b) => a.variantId.localeCompare(b.variantId)).map(i => [
    i.variantId, i.quantity, i.unitCents, i.weightGrams, i.heightCm, i.widthCm, i.lengthCm,
  ]));
}
export function pickupOption(): QuoteOption {
  return { provider: "RETIRADA", serviceId: "pickup", serviceName: "Retirada na loja", priceCents: 0, minDays: 0, maxDays: 0 };
}
export function localOption(postal: PostalAddress): QuoteOption | null {
  if (normalizeName(postal.localidade) !== normalizeName(storeShipping.localCity) || postal.uf !== storeShipping.localState) return null;
  const neighborhood = normalizeName(postal.bairro);
  // A cidade por si só não comprova que o endereço está dentro da área urbana.
  if (!neighborhood || !postal.logradouro.trim() || /\b(rural|comunidade|aldeia|ramal|zona rural)\b/.test(neighborhood + " " + normalizeName(postal.logradouro))) return null;
  const free = storeShipping.freeNeighborhoods.some(n => normalizeName(n) === neighborhood);
  if (!free && storeShipping.paidNeighborhoods.length && !storeShipping.paidNeighborhoods.some(n => normalizeName(n) === neighborhood)) return null;
  return { provider: "ENTREGA_LOCAL", serviceId: "local", serviceName: "Entrega local — Amora Concept", priceCents: free ? 0 : storeShipping.otherNeighborhoodFeeCents, minDays: storeShipping.localDeliveryEstimateDays, maxDays: storeShipping.localDeliveryEstimateDays };
}
function key(secret: string) {
  if (secret.length < 32) throw new Error("A cotação precisa ser configurada pela loja.");
  return createHmac("sha256", secret).update("amora-shipping-v1").digest();
}
export function signQuote(claim: QuoteClaim, secret: string) {
  const payload = Buffer.from(JSON.stringify(claim)).toString("base64url");
  const signature = createHmac("sha256", key(secret)).update(payload).digest("base64url");
  return payload + "." + signature;
}
export function readQuote(token: string, secret: string, now = Date.now()): QuoteClaim {
  const invalid = () => new Error("Cotação inválida ou expirada. Calcule novamente o frete.");
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra !== undefined || token.length > 8192) throw invalid();
  const expected = createHmac("sha256", key(secret)).update(payload).digest();
  const actual = Buffer.from(signature, "base64url");
  if (actual.length !== expected.length || !timingSafeEqual(expected, actual)) throw invalid();
  let claim: QuoteClaim;
  try { claim = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")); } catch { throw invalid(); }
  if (!claim || !Number.isFinite(claim.expiresAt) || claim.expiresAt <= now || !claim.option) throw invalid();
  return claim;
}
export function matchQuote(claim: QuoteClaim, expected: Pick<QuoteClaim, "userId" | "addressId" | "addressHash" | "cartHash" | "configHash">) {
  if (claim.userId !== expected.userId || claim.addressId !== expected.addressId ||
      claim.addressHash !== expected.addressHash || claim.cartHash !== expected.cartHash || claim.configHash !== expected.configHash) {
    throw new Error("A sacola, o endereço ou a configuração mudou. Calcule o frete novamente.");
  }
}
