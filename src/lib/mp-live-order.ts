import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { LiveConfig } from "./mp-live-config";
import { liveDecision, liveCheckoutUrl, verifyLiveOrder, isInitialCheckout, isWaitingPixTransfer } from "./mp-live-core";
import { createReservedOrder, confirmVerifiedOrderPayment, releaseVerifiedUnpaidOrder, type ReservedOrderDraft } from "./order-inventory";
import { isPaidOrderStatus } from "./inventory-rules";
import { liveProvider, type LiveChargeDraft } from "./mp-live-provider";

type Order = Prisma.OrderGetPayload<{ include: { items: true } }>;
type Meta = { email: string; sellerId: string; applicationId: string; origin: string; checkoutUrl?: string;
  lastUpdated?: number; lastDecision?: string; review?: boolean };
const txOptions = { maxWait: 10000, timeout: 15000 };
export const isLiveLocalId = (id: string) => /^mp-live-[a-f0-9]{32}$/.test(id);

function snapshot(order: { addressSnapshot: string }, config: LiveConfig): { address: Record<string, unknown>; meta: Meta } {
  const address = JSON.parse(order.addressSnapshot) as Record<string, unknown>;
  const meta = address._mp as Meta | undefined;
  if (!meta || typeof meta.email !== "string" || !meta.email.includes("@") ||
      meta.sellerId !== config.sellerId || meta.applicationId !== config.applicationId || meta.origin !== config.origin) {
    throw new Error("A configuração do pagamento deste pedido mudou. A loja precisa conferir a cobrança.");
  }
  return { address, meta };
}

export async function reserveLiveDraft(tx: Prisma.TransactionClient, draft: ReservedOrderDraft, email: string, config: LiveConfig) {
  if (!isLiveLocalId(draft.id)) throw new Error("Referência local inválida.");
  {
    const existing = await tx.order.findUnique({ where: { id: draft.id }, include: { items: true } });
    if (existing) {
      if (existing.userId !== draft.userId) throw new Error("Pedido inválido.");
      return { order: existing, reused: true };
    }
    // One open reservation per customer protects against double-clicks, tab reloads,
    // and a new attempt id after an uncertain network response.
    const pending = await tx.order.findFirst({ where: {
      userId: draft.userId, id: { startsWith: "mp-live-" }, stockReserved: true,
      status: "AGUARDANDO_PAGAMENTO",
    }, select: { id: true } });
    if (pending) throw new Error("Você já tem um pedido aguardando pagamento. Consulte Meus pedidos antes de iniciar outro.");
    const address = JSON.parse(draft.addressSnapshot) as Record<string, unknown>;
    const meta: Meta = { email, sellerId: config.sellerId, applicationId: config.applicationId, origin: config.origin };
    const order = await createReservedOrder(tx, { ...draft, addressSnapshot: JSON.stringify({ ...address, _mp: meta }) });
    return { order, reused: false };
  }
}

function chargeDraft(order: Order, config: LiveConfig): LiveChargeDraft {
  const { meta } = snapshot(order, config);
  return { id: order.id, number: order.number, totalCents: order.totalCents, shippingCents: order.shippingCents,
    email: meta.email, items: [...order.items].sort((a, b) => (a.variantId || "").localeCompare(b.variantId || "")) };
}

function identity(order: Order, config: LiveConfig, remoteId?: string) {
  snapshot(order, config);
  return { localId: order.id, totalCents: order.totalCents, sellerId: config.sellerId,
    applicationId: config.applicationId, remoteId: order.mpPreferenceId || remoteId };
}
function paidMethod(raw: Record<string, unknown>) {
  const p = (raw.transactions as { payments?: { status?: string; status_detail?: string; payment_method?: { id?: string; type?: string } }[] } | undefined)?.payments;
  if (!Array.isArray(p)) return undefined;
  const methods = p.filter(x => x.status === "processed" && x.status_detail === "accredited").map(x => x.payment_method);
  if (methods.length !== 1) return undefined;
  const method = methods[0];
  if (method?.id === "pix") return "PIX";
  return ({ credit_card: "CREDIT_CARD", debit_card: "DEBIT_CARD", prepaid_card: "PREPAID_CARD", ticket: "BOLETO" } as Record<string,string>)[method?.type || ""];
}

function publicResult(order: Order, config: LiveConfig, review = false) {
  const { meta } = snapshot(order, config);
  return { id: order.id, number: order.number, status: order.status, paymentStatus: order.paymentStatus,
    paymentMethod: order.paymentMethod, totalCents: order.totalCents,
    review: review || meta.review === true || order.paymentStatus === "REVISAO" };
}

/** Called only with a provider API response obtained with the server's configured live token.
 * The webhook body, return URL and browser payload must never be used as raw.
 */
export async function applyLiveRemote(db: PrismaClient, raw: unknown, config: LiveConfig,
  remoteId: string, requestedLocalId?: string) {
  const reference = (raw as { external_reference?: unknown } | null)?.external_reference;
  if (typeof reference !== "string" || !isLiveLocalId(reference)) {
    if (requestedLocalId) throw new Error("Referência de pagamento divergente.");
    return null;
  }
  if (requestedLocalId && reference !== requestedLocalId) throw new Error("Referência de pagamento divergente.");
  return db.$transaction(async tx => {
    let order = await tx.order.findUnique({ where: { id: reference }, include: { items: true } });
    if (!order) throw new Error("Pedido da loja ainda não disponível para conciliação.");
    if (order.status === "TESTE") throw new Error("Simulação não é uma venda real.");
    const expected = identity(order, config, remoteId);
    const remote = verifyLiveOrder(raw, expected);
    if (remote.id !== remoteId) throw new Error("Identificador remoto divergente.");
    const { address, meta } = snapshot(order, config);
    const date = typeof remote.last_updated_date === "string" ? Date.parse(remote.last_updated_date) : NaN;
    if (!Number.isFinite(date)) throw new Error("Não foi possível confirmar a versão da order.");
    const decision = liveDecision(raw, expected);
    const older = typeof meta.lastUpdated === "number" && date < meta.lastUpdated;
    if (older) return publicResult(order, config);
    const conflicting = date === meta.lastUpdated && meta.lastDecision !== undefined && meta.lastDecision !== decision;
    // Recovery for orders incorrectly marked REVIEW by the old parser:
    // reclassify only a verified initial checkout or unpaid Pix reservation,
    // even if the provider's last_updated_date has not advanced.
    const waitingPix = isWaitingPixTransfer(remote, order.totalCents);
    const recoverPending = conflicting && meta.lastDecision === "REVIEW" &&
      decision === "PENDING" && (isInitialCheckout(remote) || waitingPix) &&
      order.status === "AGUARDANDO_PAGAMENTO" && order.paymentStatus === "PENDENTE" &&
      order.stockReserved;
    if (conflicting && !recoverPending) throw new Error("Respostas de pagamento divergentes. Consulte novamente.");
    const collision = await tx.order.findFirst({ where: { mpPreferenceId: remote.id, id: { not: order.id } }, select: { id: true } });
    if (collision) throw new Error("Identificador remoto já associado a outro pedido.");
    if (typeof remote.checkout_url === "string") meta.checkoutUrl = liveCheckoutUrl(raw, expected);
    meta.lastUpdated = date;
    meta.lastDecision = decision;
    meta.review = decision === "REVIEW" || order.paymentStatus === "REVISAO";

    // Link early, including when a signed event reaches us before POST returns.
    order = await tx.order.update({ where: { id: order.id }, data: {
      mpPreferenceId: remote.id, addressSnapshot: JSON.stringify({ ...address, _mp: meta }),
      ...((decision === "PENDING" || decision === "REVIEW") && order.status === "AGUARDANDO_PAGAMENTO" &&
        order.paymentStatus === "PENDENTE" && order.stockReserved
        ? { paymentMethod: decision === "PENDING" && waitingPix ? "PIX" : null } : {}),
    }, include: { items: true } });

    if (decision === "APPROVE") {
      if (order.status === "AGUARDANDO_PAGAMENTO" && order.paymentStatus === "PENDENTE") {
        await confirmVerifiedOrderPayment(tx, { orderId: order.id, providerOrderId: remote.id, paidCents: order.totalCents });
        const method = paidMethod(remote);
        await tx.order.update({ where: { id: order.id }, data: { paymentMethod: method ?? null } });
      } else if (!(order.paymentStatus === "APROVADO" && isPaidOrderStatus(order.status))) {
        // Contradictory terminal state: never make a new sale or alter stock.
        await tx.order.update({ where: { id: order.id }, data: { paymentStatus: "REVISAO" } });
      }
    } else if (decision === "RELEASE_CANCELED" || decision === "RELEASE_EXPIRED") {
      const reason = decision === "RELEASE_EXPIRED" ? "EXPIRADO" : "CANCELADO";
      if (order.status === "AGUARDANDO_PAGAMENTO" && order.paymentStatus === "PENDENTE") {
        await releaseVerifiedUnpaidOrder(tx, { orderId: order.id, providerOrderId: remote.id, reason });
      } else if (!(order.status === "CANCELADO" && !order.stockReserved &&
        ["EXPIRADO", "CANCELADO", "RECUSADO"].includes(order.paymentStatus))) {
        await tx.order.update({ where: { id: order.id }, data: { paymentStatus: "REVISAO" } });
      }
    } else if ((decision === "REVIEW" || decision === "PENDING") && order.paymentStatus === "APROVADO") {
      // Refunds/chargebacks must block further fulfillment, not put returned stock
      // back automatically. The store must review and process returns separately.
      await tx.order.update({ where: { id: order.id }, data: { paymentStatus: "REVISAO" } });
    }
    const final = await tx.order.findUniqueOrThrow({ where: { id: order.id }, include: { items: true } });
    return publicResult(final, config);
  }, txOptions);
}

type Provider = ReturnType<typeof liveProvider>;
export async function resumeLiveOrder(db: PrismaClient, order: Order, config: LiveConfig, provider: Provider, allowCreate: boolean, allowOpen = allowCreate) {
  const meta = snapshot(order, config).meta;
  if (order.status !== "AGUARDANDO_PAGAMENTO" || order.paymentStatus !== "PENDENTE" || !order.stockReserved)
    return publicResult(order, config);
  // A retry with the same idempotency key is restricted to a short window.
  // Afterwards a missing provider ID must be checked by the merchant/webhook.
  if (!order.mpPreferenceId && (!allowCreate || Date.now() - order.createdAt.getTime() > 10 * 60 * 1000)) {
    throw new Error("A cobrança ainda precisa ser conciliada pela loja. Não inicie outro pedido.");
  }
  if (!order.mpPreferenceId) await provider.assertSeller();
  const raw = order.mpPreferenceId ? await provider.get(order.mpPreferenceId) : await provider.create(chargeDraft(order, config));
  const verified = verifyLiveOrder(raw, identity(order, config));
  const result = await applyLiveRemote(db, raw, config, verified.id, order.id);
  if (!result) throw new Error("Não foi possível conciliar a cobrança.");
  if (!allowOpen || result.status !== "AGUARDANDO_PAGAMENTO" || result.paymentStatus !== "PENDENTE" || result.review ||
      !(verified.status === "created" || (verified.status === "action_required" && verified.status_detail === "waiting_payment") || isWaitingPixTransfer(verified, order.totalCents))) return result;
  // GET may omit checkout_url; reuse the original verified URL, or construct
  // the documented redirect for the verified remote ID only.
  const url = typeof verified.checkout_url === "string" ? verified.checkout_url :
    meta.checkoutUrl || "https://www.mercadopago.com.br/checkout/v1/redirect?order_id=" + encodeURIComponent(verified.id);
  return { ...result, checkoutUrl: liveCheckoutUrl({ ...verified, checkout_url: url }, identity(order, config, verified.id)) };
}

export async function cancelLiveOrder(db: PrismaClient, order: Order, config: LiveConfig, provider: Provider) {
  if (!order.mpPreferenceId) throw new Error("A loja precisa localizar a cobrança antes de cancelá-la.");
  if (order.status !== "AGUARDANDO_PAGAMENTO" || order.paymentStatus !== "PENDENTE" || !order.stockReserved)
    throw new Error("Somente pedidos ainda não pagos podem ser cancelados por esta opção.");
  const raw = await provider.get(order.mpPreferenceId);
  const verified = verifyLiveOrder(raw, identity(order, config));
  if (liveDecision(raw, identity(order, config)) === "PENDING" &&
      ["created", "action_required"].includes(String(verified.status)) && verified.status_detail !== "waiting_capture") {
    try { await provider.cancel(order.mpPreferenceId); }
    catch { /* An uncertain cancellation is never proof. Re-read below. */ }
    return applyLiveRemote(db, await provider.get(order.mpPreferenceId), config, order.mpPreferenceId, order.id);
  }
  return applyLiveRemote(db, raw, config, order.mpPreferenceId, order.id);
}
