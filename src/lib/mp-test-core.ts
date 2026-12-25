import { createHash } from "node:crypto";

export type TestRemoteOrder = {
  id: string; external_reference: string; currency: string; country_code: string;
  total_amount: string; total_paid_amount?: string; status: string; status_detail?: string;
  checkout_url?: string;
  transactions?: { payments?: { id?: string; status?: string; status_detail?: string; payment_method?: { type?: string } }[] };
};

export function localTestId(userId: string, attempt: string) {
  return "mp-test-" + createHash("sha256").update(JSON.stringify([userId, attempt])).digest("hex").slice(0, 32);
}
export function idempotencyKey(id: string) {
  const h = createHash("sha256").update(id).digest("hex").slice(0, 32);
  return [h.slice(0,8),h.slice(8,12),"4"+h.slice(13,16),"a"+h.slice(17,20),h.slice(20,32)].join("-");
}
export function amount(cents: number) {
  if (!Number.isSafeInteger(cents) || cents < 0) throw new Error("Valor inválido.");
  return (cents / 100).toFixed(2);
}
export function remoteMoneyCents(value: unknown) {
  if (typeof value !== "string" || !/^\d+(?:\.\d{1,2})?$/.test(value)) return null;
  const n = Math.round(Number(value) * 100);
  return Number.isSafeInteger(n) ? n : null;
}
export function validTestId(id: unknown): id is string {
  return typeof id === "string" && /^ORDTST[A-Z0-9]{8,100}$/.test(id);
}
export function verifyTestOrder(remote: TestRemoteOrder, localId: string, totalCents: number, expectedId?: string) {
  if (!remote || !validTestId(remote.id) || (expectedId && remote.id !== expectedId) ||
      remote.external_reference !== localId || remote.currency !== "BRL" || remote.country_code !== "BRA" ||
      remoteMoneyCents(remote.total_amount) !== totalCents) {
    throw new Error("O Mercado Pago não retornou uma order de TESTE brasileira com os dados esperados. Confira as credenciais de teste.");
  }
}
export function safeCheckoutUrl(remote: TestRemoteOrder) {
  if (!validTestId(remote.id) || typeof remote.checkout_url !== "string") throw new Error("URL de checkout de teste indisponível.");
  const u = new URL(remote.checkout_url);
  if (u.protocol !== "https:" || u.hostname !== "www.mercadopago.com.br" || u.port || u.username || u.password ||
      u.pathname !== "/checkout/v1/redirect" || u.searchParams.get("order_id") !== remote.id) {
    throw new Error("URL de pagamento de teste inválida.");
  }
  return u.href;
}
export function testStatus(remote: TestRemoteOrder, totalCents: number) {
  if (remote.status === "processed" && remote.status_detail === "accredited" && remoteMoneyCents(remote.total_paid_amount) === totalCents) return "TESTE_APROVADO";
  if (remote.status === "processed" && remote.status_detail === "accredited") return "TESTE_VALOR_DIVERGENTE";
  if (["failed", "canceled", "expired", "refunded", "charged_back"].includes(remote.status)) return "TESTE_" + remote.status.toUpperCase();
  return "TESTE_PENDENTE";
}
