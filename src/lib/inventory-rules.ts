export type StockLine = { variantId: string | null; quantity: number; sku: string };
export const MAX_STOCK = 2147483647;
export function normalizeStockLines<T extends StockLine>(lines: T[]) {
  if (!lines.length || lines.length > 100) throw new Error("Pedido sem peças ou fora do limite.");
  const seen = new Set<string>();
  for (const line of lines) {
    if (!line.variantId || !line.sku || !Number.isSafeInteger(line.quantity) ||
        line.quantity < 1 || line.quantity > MAX_STOCK || seen.has(line.variantId)) {
      throw new Error("Variação, quantidade ou composição do pedido inválida.");
    }
    seen.add(line.variantId);
  }
  // Stable order reduces the risk of conflicting locks when two carts overlap.
  return lines.map(line => ({ ...line, variantId: line.variantId! }))
    .sort((a, b) => a.variantId.localeCompare(b.variantId));
}

export const PAID_ORDER_STATUSES = ["PAGAMENTO_APROVADO", "EM_PREPARACAO", "ENVIADO", "EM_TRANSITO", "ENTREGUE"] as const;
export function isPaidOrderStatus(status: string) {
  return (PAID_ORDER_STATUSES as readonly string[]).includes(status);
}
export function validCancellationReason(reason: string) {
  return ["CANCELADO", "EXPIRADO", "RECUSADO"].includes(reason);
}
export function validRealOrderReference(id: string) {
  return /^ORD[A-Z0-9]{8,100}$/.test(id) && !id.startsWith("ORDTST");
}
