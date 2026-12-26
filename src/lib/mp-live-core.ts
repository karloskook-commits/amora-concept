// Production validation is intentionally separate from the sandbox.
// This module performs no network requests and never writes to the database.
import { createHash } from "node:crypto";
import { validRealOrderReference } from "./inventory-rules";
import { remoteMoneyCents } from "./mp-test-core";

export type LiveOrderIdentity = {
  localId: string;
  totalCents: number;
  sellerId: string;
  applicationId: string;
  remoteId?: string;
};

function obj(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Resposta de pagamento inválida.");
  }
  return value as Record<string, unknown>;
}

function providerId(value: unknown): string | null {
  if (typeof value === "string" && /^\d{1,30}$/.test(value)) return value;
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) return String(value);
  return null;
}

export function localLiveId(userId: string, attempt: string) {
  return "mp-live-" + createHash("sha256").update(JSON.stringify([userId, attempt])).digest("hex").slice(0, 32);
}

export function verifyLiveOrder(raw: unknown, expected: LiveOrderIdentity) {
  const remote = obj(raw);
  const integration = obj(remote.integration_data);
  if (!/^mp-live-[a-f0-9]{32}$/.test(expected.localId) ||
      !Number.isSafeInteger(expected.totalCents) || expected.totalCents <= 0 ||
      !providerId(expected.sellerId) || !providerId(expected.applicationId) ||
      typeof remote.id !== "string" || !validRealOrderReference(remote.id) ||
      (expected.remoteId && remote.id !== expected.remoteId) ||
      remote.external_reference !== expected.localId ||
      remote.type !== "online" || remote.processing_mode !== "manual" ||
      remote.currency !== "BRL" || remote.country_code !== "BRA" ||
      providerId(remote.user_id) !== expected.sellerId ||
      providerId(integration.application_id) !== expected.applicationId ||
      remoteMoneyCents(remote.total_amount) !== expected.totalCents) {
    throw new Error("Order real não corresponde à loja, aplicação, moeda ou pedido esperado.");
  }
  return remote as Record<string, unknown> & { id: string };
}

// Only export a real Checkout Pro address for the explicitly verified order.
export function liveCheckoutUrl(raw: unknown, expected: LiveOrderIdentity) {
  const remote = verifyLiveOrder(raw, expected);
  if (typeof remote.checkout_url !== "string") throw new Error("Endereço de pagamento indisponível.");
  const url = new URL(remote.checkout_url);
  if (url.protocol !== "https:" || url.hostname !== "www.mercadopago.com.br" ||
      url.port || url.username || url.password || url.hash ||
      url.pathname !== "/checkout/v1/redirect" ||
      url.searchParams.getAll("order_id").length !== 1 || url.searchParams.get("order_id") !== remote.id) {
    throw new Error("Endereço de pagamento real inválido.");
  }
  return url.href;
}

// An authenticated initial Checkout Pro order may omit status_detail and
// total_paid_amount. Absence is NOT proof of zero for terminal states.
export function isInitialCheckout(raw: Record<string, unknown>): boolean {
  if (raw.status !== "created" || (raw.status_detail !== undefined && raw.status_detail !== "created")) return false;
  if (raw.total_paid_amount !== undefined && remoteMoneyCents(raw.total_paid_amount) !== 0) return false;
  const tx = raw.transactions;
  if (tx === undefined) return true;
  if (!tx || typeof tx !== "object" || Array.isArray(tx)) return false;
  const payments = (tx as Record<string, unknown>).payments;
  return payments === undefined || (Array.isArray(payments) && payments.length === 0);
}

// A generated Pix awaiting bank transfer can omit both paid-amount fields.
// This exception is ONLY for the verified, still-unpaid, nonterminal state.
export function isWaitingPixTransfer(raw: Record<string, unknown>, totalCents: number): boolean {
  if (raw.status !== "action_required" || raw.status_detail !== "waiting_transfer") return false;
  if (raw.total_paid_amount !== undefined && remoteMoneyCents(raw.total_paid_amount) !== 0) return false;
  const tx = raw.transactions;
  if (!tx || typeof tx !== "object" || Array.isArray(tx)) return false;
  const payments = (tx as Record<string, unknown>).payments;
  if (!Array.isArray(payments) || payments.length !== 1) return false;
  const value = payments[0];
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const payment = value as Record<string, unknown>;
  const method = payment.payment_method;
  if (!method || typeof method !== "object" || Array.isArray(method)) return false;
  const pm = method as Record<string, unknown>;
  return payment.status === "action_required" && payment.status_detail === "waiting_transfer" &&
    pm.id === "pix" && (pm.type === undefined || pm.type === "bank_transfer") &&
    remoteMoneyCents(payment.amount) === totalCents &&
    (payment.paid_amount === undefined || remoteMoneyCents(payment.paid_amount) === 0);
}

export type LiveDecision = "PENDING" | "APPROVE" | "RELEASE_CANCELED" | "RELEASE_EXPIRED" | "REVIEW";
export function liveDecision(raw: unknown, expected: LiveOrderIdentity): LiveDecision {
  const remote = verifyLiveOrder(raw, expected);
  const paid = remoteMoneyCents(remote.total_paid_amount);
  if (remote.status === "processed" && remote.status_detail === "accredited") {
    return paid === expected.totalCents ? "APPROVE" : "REVIEW";
  }
  // Checkout Pro Orders reports terminal unpaid expiration as canceled/canceled.
  // Do not release on a timeout, a failed payment attempt, or an ambiguous balance.
  if (remote.status === "canceled" && remote.status_detail === "canceled") {
    return paid === 0 ? "RELEASE_CANCELED" : "REVIEW";
  }
  if (remote.status === "expired" && remote.status_detail === "expired") {
    return paid === 0 ? "RELEASE_EXPIRED" : "REVIEW";
  }
  if (isInitialCheckout(remote)) return "PENDING";
  if (remote.status === "action_required" && remote.status_detail === "waiting_transfer") {
    return isWaitingPixTransfer(remote, expected.totalCents) ? "PENDING" : "REVIEW";
  }
  if (["processing", "action_required"].includes(String(remote.status)) && paid === 0) {
    return "PENDING";
  }
  // Refunds, disputes, unknown/missing states and failed attempts need reconciliation.
  return "REVIEW";
}
