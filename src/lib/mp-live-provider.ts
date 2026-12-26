import { idempotencyKey, amount } from "./mp-test-core";
import { validRealOrderReference } from "./inventory-rules";
import type { LiveConfig } from "./mp-live-config";

export type LiveChargeDraft = { id: string; number: number; email: string; totalCents: number; shippingCents: number; excludePix?: boolean;
  items: { productName: string; quantity: number; unitCents: number }[] };

export function buildLivePayload(order: LiveChargeDraft, origin: string) {
  const items = order.items.map(i => ({ title: i.productName.slice(0, 100), quantity: i.quantity, unit_price: amount(i.unitCents) }));
  if (order.shippingCents > 0) items.push({ title: "Frete da encomenda", quantity: 1, unit_price: amount(order.shippingCents) });
  const sum = order.items.reduce((total, i) => total + i.unitCents * i.quantity, order.shippingCents);
  if (!Number.isSafeInteger(sum) || sum !== order.totalCents || sum <= 0 || !order.items.length ||
      order.items.some(i => !Number.isSafeInteger(i.quantity) || i.quantity <= 0))
    throw new Error("Total da order real inválido.");
  const back = origin + "/conta";
  return {
    type: "online", processing_mode: "manual", capture_mode: "automatic_async",
    total_amount: amount(order.totalCents), external_reference: order.id,
    payer: { email: order.email }, description: "Amora Concept #" + order.number,
    items, expiration_time: "P1D",
    config: { ...(order.excludePix ? { payment_method: { not_allowed_types: ["bank_transfer"] } } : {}), online: { success_url: back, failure_url: back, pending_url: back,
      auto_return: "all", retries: { allowed: false } } },
  };
}

export function buildPixPayload(order: LiveChargeDraft, origin: string) {
  // The same server-side item and freight validation applies.
  const validated = buildLivePayload(order, origin);
  return { type: "online", processing_mode: "automatic",
    total_amount: validated.total_amount, external_reference: order.id,
    payer: { email: order.email },
    transactions: { payments: [{ amount: validated.total_amount,
      payment_method: { id: "pix", type: "bank_transfer" } }] } };
}

export function liveProvider(config: LiveConfig, fetcher: typeof fetch = fetch) {
  async function request(path: string, method: "GET" | "POST", body?: object, key?: string): Promise<unknown> {
    let response: Response;
    try {
      response = await fetcher("https://api.mercadopago.com" + path, {
        method, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(12000),
        headers: { Authorization: "Bearer " + config.token, Accept: "application/json",
          "Content-Type": "application/json", ...(key ? { "X-Idempotency-Key": key } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    } catch { throw new Error("Não foi possível conectar ao Mercado Pago."); }
    if (!response.ok) {
      console.warn("Mercado Pago produção: HTTP", response.status);
      throw new Error("Mercado Pago não confirmou a operação. Consulte o pedido antes de tentar novamente.");
    }
    return response.json();
  }
  function orderPath(id: string) {
    if (!validRealOrderReference(id)) throw new Error("Identificador real inválido.");
    return "/v1/orders/" + encodeURIComponent(id);
  }
  return {
    async assertSeller() {
      const raw = await request("/users/me", "GET") as { id?: unknown; site_id?: unknown };
      if (raw?.site_id !== "MLB" || String(raw.id) !== config.sellerId) throw new Error("A credencial não pertence à conta brasileira configurada.");
    },
    create(order: LiveChargeDraft) {
      return request("/v1/orders", "POST", (config.channel === "pix" ? buildPixPayload(order, config.origin) : buildLivePayload(order, config.origin)), idempotencyKey(order.id));
    },
    get(id: string) { return request(orderPath(id), "GET"); },
    cancel(id: string) { return request(orderPath(id) + "/cancel", "POST", undefined, idempotencyKey("cancel:" + id)); },
  };
}
