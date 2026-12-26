// Configurações exclusivas de produção. Não reutilize as credenciais de teste.
import { createHash } from "node:crypto";

export const LIVE_ORIGIN = "https://lojaamoraconcept.com.br";
export type LiveChannel = "pro" | "pix";
export type LiveConfig = { channel?: LiveChannel; token: string; secret: string; sellerId: string; applicationId: string; origin: string };
type Env = Record<string, string | undefined>;

export function liveConfig(env: Env = process.env): LiveConfig | null {
  const token = env.MERCADO_PAGO_LIVE_ACCESS_TOKEN?.trim() || "";
  const secret = env.MERCADO_PAGO_LIVE_WEBHOOK_SECRET?.trim() || "";
  const sellerId = env.MERCADO_PAGO_LIVE_SELLER_ID?.trim() || "";
  const applicationId = env.MERCADO_PAGO_LIVE_APPLICATION_ID?.trim() || "";
  const origin = env.APP_URL?.trim().replace(/\/$/, "") || "";
  if (env.NODE_ENV !== "production" || origin !== LIVE_ORIGIN ||
      !/^APP_USR-[A-Za-z0-9_-]{10,}$/.test(token) ||
      token === env.MERCADO_PAGO_ACCESS_TOKEN?.trim() ||
      secret.length < 32 || secret === env.MERCADO_PAGO_WEBHOOK_TEST_SECRET?.trim() ||
      !/^[1-9]\d{0,29}$/.test(sellerId) || !/^[1-9]\d{0,29}$/.test(applicationId)) return null;
  return { token, secret, sellerId, applicationId, origin };
}

export function liveCheckoutEnabled(env: Env = process.env) {
  return Boolean(liveConfig(env) && env.MERCADO_PAGO_LIVE_ENABLED === "true" &&
    env.MERCADO_PAGO_LIVE_WEBHOOK_READY === "true" &&
    env.MERCADO_PAGO_TEST_ENABLED !== "true");
}

// In production, the legacy endpoint must never create non-reserved unpaid orders.
export function legacyCheckoutBlocked(env: Env = process.env) {
  return env.NODE_ENV === "production" || env.MERCADO_PAGO_LIVE_ENABLED === "true";
}

// Independent Checkout Transparente credentials; never use the Pro or test token.
export function pixConfig(env: Env = process.env): LiveConfig | null {
  const token = env.MERCADO_PAGO_PIX_ACCESS_TOKEN?.trim() || "";
  const secret = env.MERCADO_PAGO_PIX_WEBHOOK_SECRET?.trim() || "";
  const sellerId = env.MERCADO_PAGO_LIVE_SELLER_ID?.trim() || "";
  const applicationId = env.MERCADO_PAGO_PIX_APPLICATION_ID?.trim() || "";
  const origin = env.APP_URL?.trim().replace(/\/$/, "") || "";
  const testHash = env.MERCADO_PAGO_PIX_TEST_TOKEN_SHA256?.trim().toLowerCase() || "";
  if (env.NODE_ENV !== "production" || origin !== LIVE_ORIGIN ||
      !/^APP_USR-[A-Za-z0-9_-]{10,}$/.test(token) ||
      !/^[a-f0-9]{64}$/.test(testHash) || createHash("sha256").update(token).digest("hex") === testHash ||
      [env.MERCADO_PAGO_ACCESS_TOKEN, env.MERCADO_PAGO_LIVE_ACCESS_TOKEN].some(v => v?.trim() === token) ||
      secret.length < 32 || [env.MERCADO_PAGO_WEBHOOK_TEST_SECRET, env.MERCADO_PAGO_LIVE_WEBHOOK_SECRET].some(v => v?.trim() === secret) ||
      !/^[1-9]\d{0,29}$/.test(sellerId) || !/^[1-9]\d{0,29}$/.test(applicationId) ||
      applicationId === env.MERCADO_PAGO_LIVE_APPLICATION_ID?.trim()) return null;
  return { channel: "pix", token, secret, sellerId, applicationId, origin };
}
export function pixCheckoutEnabled(env: Env = process.env) {
  return Boolean(pixConfig(env) && env.MERCADO_PAGO_PIX_ENABLED === "true" &&
    env.MERCADO_PAGO_PIX_WEBHOOK_READY === "true" && env.MERCADO_PAGO_TEST_ENABLED !== "true");
}
export function paymentConfig(channel: LiveChannel) { return channel === "pix" ? pixConfig() : liveConfig(); }
export function paymentEnabled(channel: LiveChannel) { return channel === "pix" ? pixCheckoutEnabled() : liveCheckoutEnabled(); }
export function orderChannel(addressSnapshot: string): LiveChannel {
  const value = JSON.parse(addressSnapshot)?._mp?.channel;
  if (value === undefined || value === "pro") return "pro";
  if (value === "pix") return "pix";
  throw new Error("Canal de pagamento inválido.");
}
