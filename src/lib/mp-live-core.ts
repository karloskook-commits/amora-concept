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
  channel?: "pro" | "pix";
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
      remote.type !== "online" || remote.processing_mode !== (expected.channel === "pix" ? "automatic" : "manual") ||
      (expected.channel === "pix" ? (remote.currency !== undefined && remote.currency !== "BRL") : remote.currency !== "BRL") ||
      remote.country_code !== "BRA" || remote.live_mode === false ||
      providerId(remote.user_id) !== expected.sellerId ||
      providerId(integration.application_id) !== expected.applicationId ||
      remoteMoneyCents(remote.total_amount) !== expected.totalCents) {
    throw new Error("Order real não corresponde à loja, aplicação, moeda ou pedido esperado.");
  }
  if (expected.channel === "pix") verifiedPixPayment(remote, expected.totalCents);
  return remote as Record<string, unknown> & { id: string };
}

// Only export a real Checkout Pro address for the explicitly verified order.
export function liveCheckoutUrl(raw: unknown, expected: LiveOrderIdentity) {
  if (expected.channel === "pix") throw new Error("Pix direto não utiliza checkout externo.");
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

// The cancellation endpoint and GET document an explicit terminal transaction
// state (canceled/canceled_transaction). A Pix can omit paid-amount fields in
// this state; absence alone is NEVER enough. Both levels must be canceled,
// exactly one corresponding Pix must exist, and no positive/invalid capture,
// payment, refund or dispute evidence can be present.
export function isConfirmedUnpaidPixCancellation(remote: Record<string, unknown>, totalCents: number): boolean {
  if (remote.status !== "canceled" || !["canceled", "canceled_transaction"].includes(String(remote.status_detail))) return false;
  const zeroOrAbsent = (value: unknown) => value === undefined || remoteMoneyCents(value) === 0;
  const noEvents = (value: unknown) => value === undefined || (Array.isArray(value) && value.length === 0);
  if (!["total_paid_amount", "total_confirmed_amount", "total_refunded_amount"].every(k => zeroOrAbsent(remote[k])) ||
      !noEvents(remote.refunds) || !noEvents(remote.chargebacks)) return false;
  const tx = remote.transactions;
  if (!tx || typeof tx !== "object" || Array.isArray(tx)) return false;
  const transaction = tx as Record<string, unknown>;
  if (!noEvents(transaction.refunds) || !noEvents(transaction.chargebacks)) return false;
  const payments = transaction.payments;
  if (!Array.isArray(payments) || payments.length !== 1) return false;
  const value = payments[0];
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const payment = value as Record<string, unknown>;
  if (payment.status !== "canceled" || payment.status_detail !== "canceled_transaction" ||
      remoteMoneyCents(payment.amount) !== totalCents ||
      !["paid_amount", "confirmed_amount", "refunded_amount"].every(k => zeroOrAbsent(payment[k])) ||
      !noEvents(payment.refunds) || !noEvents(payment.chargebacks)) return false;
  const method = payment.payment_method;
  if (!method || typeof method !== "object" || Array.isArray(method)) return false;
  const pm = method as Record<string, unknown>;
  return pm.id === "pix" && (pm.type === undefined || pm.type === "bank_transfer");
}

// Checkout Pro can be canceled before a payment transaction exists. The
// authenticated GET must explicitly report canceled/canceled (not refunded,
// failed, or an unknown reason). An omitted payments field is consistent with
// an unstarted checkout; it is never sufficient without this terminal state.
// Every financial field/collection that is present must be noncontradictory.
export function isConfirmedUnpaidEmptyProCancellation(remote: Record<string, unknown>): boolean {
  if (remote.processing_mode !== "manual" || remote.status !== "canceled" || remote.status_detail !== "canceled") return false;
  const zeroOrAbsent = (value: unknown) => value === undefined || remoteMoneyCents(value) === 0;
  const noEvents = (value: unknown) => value === undefined || (Array.isArray(value) && value.length === 0);
  if (!["total_paid_amount", "total_confirmed_amount", "total_refunded_amount", "total_captured_amount"].every(k => zeroOrAbsent(remote[k])) ||
      !noEvents(remote.refunds) || !noEvents(remote.chargebacks)) return false;
  if (remote.transactions === undefined) return true;
  if (!remote.transactions || typeof remote.transactions !== "object" || Array.isArray(remote.transactions)) return false;
  const tx = remote.transactions as Record<string, unknown>;
  return noEvents(tx.payments) && noEvents(tx.refunds) && noEvents(tx.chargebacks);
}

export type LiveDecision = "PENDING" | "APPROVE" | "RELEASE_CANCELED" | "RELEASE_EXPIRED" | "REVIEW";
export function liveDecision(raw: unknown, expected: LiveOrderIdentity): LiveDecision {
  const remote = verifyLiveOrder(raw, expected);
  const paid = remoteMoneyCents(remote.total_paid_amount);
  if (expected.channel === "pix") {
    const { payment } = verifiedPixPayment(remote, expected.totalCents);
    const txPaid = remoteMoneyCents(payment.paid_amount);
    if (remote.status === "processed" && remote.status_detail === "accredited")
      return paid === expected.totalCents && txPaid === expected.totalCents &&
        payment.status === "processed" && payment.status_detail === "accredited" ? "APPROVE" : "REVIEW";
    if (isConfirmedUnpaidPixCancellation(remote, expected.totalCents)) return "RELEASE_CANCELED";
    // Terminal status must agree at both levels and prove zero paid.
    if (paid === 0 && (payment.paid_amount === undefined || txPaid === 0)) {
      if (remote.status === "canceled" && remote.status_detail === "canceled" &&
          payment.status === "canceled" && payment.status_detail === "canceled") return "RELEASE_CANCELED";
      if (["canceled", "failed", "expired"].includes(String(remote.status)) && remote.status_detail === "expired" &&
          ["canceled", "failed", "expired"].includes(String(payment.status)) && payment.status_detail === "expired") return "RELEASE_EXPIRED";
    }
    if (isWaitingPixTransfer(remote, expected.totalCents)) return "PENDING";
    if (remote.status === "processing" && payment.status === "processing" &&
        (remote.total_paid_amount === undefined || paid === 0) &&
        (payment.paid_amount === undefined || txPaid === 0)) return "PENDING";
    return "REVIEW";
  }
  if (remote.status === "processed" && remote.status_detail === "accredited") {
    return paid === expected.totalCents ? "APPROVE" : "REVIEW";
  }
  if (isConfirmedUnpaidPixCancellation(remote, expected.totalCents) || isConfirmedUnpaidEmptyProCancellation(remote)) return "RELEASE_CANCELED";
  // Nonempty Pro transactions are deliberately not inferred unpaid from
  // a zero total alone. A contradiction stays in reconciliation.
  if (remote.status === "canceled" && remote.status_detail === "canceled") return "REVIEW";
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

export function verifiedPixPayment(raw: Record<string, unknown>, totalCents: number) {
  const payments = obj(raw.transactions).payments;
  if (!Array.isArray(payments) || payments.length !== 1) throw new Error("Transação Pix divergente.");
  const payment = obj(payments[0]);
  const method = obj(payment.payment_method);
  if (typeof payment.id !== "string" || !/^PAY[A-Z0-9]{8,100}$/.test(payment.id) ||
      method.id !== "pix" || method.type !== "bank_transfer" ||
      remoteMoneyCents(payment.amount) !== totalCents) throw new Error("Transação Pix divergente.");
  let ticketUrl: string | undefined;
  if (method.ticket_url !== undefined) {
    if (typeof method.ticket_url !== "string") throw new Error("Ticket Pix inválido.");
    const u = new URL(method.ticket_url);
    if (u.protocol !== "https:" || u.hostname !== "www.mercadopago.com.br" ||
        u.username || u.password || u.port || u.hash || !/^\/payments\/\d+\/ticket$/.test(u.pathname))
      throw new Error("Ticket Pix não pertence à produção.");
    ticketUrl = u.href;
  }
  return { payment, method, ticketUrl, paymentId: payment.id };
}
export type PixDetails = { code: string; imageBase64?: string; expiresAt?: string; ticketUrl?: string };
export function pixDetails(raw: Record<string, unknown>, totalCents: number): PixDetails | undefined {
  if (!isWaitingPixTransfer(raw, totalCents)) return;
  const { payment, method, ticketUrl } = verifiedPixPayment(raw, totalCents);
  const code = method.qr_code;
  if (typeof code !== "string" || !/^000201[ -~]{20,2000}$/.test(code)) return;
  const image = method.qr_code_base64;
  const imageBase64 = typeof image === "string" && image.length < 600000 &&
    /^iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/.test(image) ? image : undefined;
  const date = typeof payment.date_of_expiration === "string" ? Date.parse(payment.date_of_expiration) : NaN;
  if (Number.isFinite(date) && date <= Date.now()) return;
  return { code, imageBase64, ticketUrl, expiresAt: Number.isFinite(date) ? new Date(date).toISOString() : undefined };
}
