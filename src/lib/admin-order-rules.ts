import { validRealOrderReference } from "./inventory-rules";

export type AdminOrderState = {
  status: string;
  paymentStatus: string;
  stockReserved: boolean;
  mpPreferenceId: string | null;
  shippingProvider: string;
};

// A staff member manages fulfillment, not the provider's payment ledger.
export function allowedAdminTransitions(order: AdminOrderState): string[] {
  if (order.status === "TESTE") return [];
  // Legacy requests with no payment and no reserved pieces may be discarded.
  if (order.status === "AGUARDANDO_PAGAMENTO" && order.paymentStatus === "PENDENTE" &&
      !order.stockReserved && !order.mpPreferenceId) return ["CANCELADO"];

  if (order.paymentStatus !== "APROVADO" || !order.stockReserved ||
      !order.mpPreferenceId || !validRealOrderReference(order.mpPreferenceId)) return [];

  switch (order.status) {
    case "PAGAMENTO_APROVADO": return ["EM_PREPARACAO"];
    case "EM_PREPARACAO": return order.shippingProvider === "RETIRADA" ? ["ENTREGUE"] : ["ENVIADO"];
    case "ENVIADO": return ["EM_TRANSITO", "ENTREGUE"];
    case "EM_TRANSITO": return ["ENTREGUE"];
    default: return [];
  }
}
