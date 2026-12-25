import { amount, idempotencyKey, validTestId, type TestRemoteOrder } from "@/lib/mp-test-core";

export function paymentTestEnabled() {
  return process.env.MERCADO_PAGO_LIVE_ENABLED !== "true" && process.env.MERCADO_PAGO_TEST_ENABLED === "true" && Boolean(process.env.MERCADO_PAGO_ACCESS_TOKEN?.trim());
}
async function mpRequest(path: string, method = "GET", body?: object, key?: string): Promise<TestRemoteOrder> {
  if (!paymentTestEnabled()) throw new Error("Pagamento de teste ainda não configurado pela loja.");
  let response: Response;
  try {
    response = await fetch("https://api.mercadopago.com" + path, {
      method, cache: "no-store", signal: AbortSignal.timeout(15000), redirect: "error",
      headers: { "Accept": "application/json", "Content-Type": "application/json", "Authorization": `Bearer ${process.env.MERCADO_PAGO_ACCESS_TOKEN!.trim()}`, ...(key ? { "X-Idempotency-Key": key } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch { throw new Error("Não foi possível conectar ao Mercado Pago. Confira sua conexão e tente novamente."); }
  if (!response.ok) {
    // Não retorna corpo de requisição, credenciais, dados internos ou resposta bruta para o navegador.
    console.warn("Mercado Pago teste: HTTP", response.status);
    throw new Error(`Mercado Pago retornou HTTP ${response.status}. Confira o Access Token de teste e o produto Checkout Pro com Orders.`);
  }
  return await response.json() as TestRemoteOrder;
}
export function createTestOrder(order: {
  id: string; number: number; totalCents: number; shippingCents: number;
  items: { productName: string; quantity: number; unitCents: number }[];
}, email: string) {
  const items = order.items.map(i => ({ title: i.productName.slice(0,100), quantity: i.quantity, unit_price: amount(i.unitCents) }));
  if (order.shippingCents > 0) items.push({ title: "Frete da encomenda", quantity: 1, unit_price: amount(order.shippingCents) });
  return mpRequest("/v1/orders", "POST", {
    type: "online", processing_mode: "manual", capture_mode: "automatic",
    total_amount: amount(order.totalCents), external_reference: order.id, payer: { email },
    description: `Amora Concept - TESTE #${order.number}`, items,
  }, idempotencyKey(order.id));
}
export function getTestOrder(id: string) {
  if (!validTestId(id)) throw new Error("Identificador de order de teste inválido.");
  return mpRequest("/v1/orders/" + encodeURIComponent(id));
}
