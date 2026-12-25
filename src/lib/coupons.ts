import { formatBRL } from "./money";

export type CouponRule = {
  type: string;
  value: number;
  minSubtotal: number;
  active: boolean;
  expiresAt: Date | null;
  maxUses: number | null;
  usedCount: number;
};

export function evaluateCoupon(coupon: CouponRule, subtotal: number, now = new Date()) {
  if (!coupon.active) return { ok: false as const, error: "Este cupom não está ativo." };
  if (coupon.expiresAt && coupon.expiresAt.getTime() < now.getTime()) {
    return { ok: false as const, error: "Este cupom expirou." };
  }
  if (coupon.maxUses != null && coupon.usedCount >= coupon.maxUses) {
    return { ok: false as const, error: "Este cupom atingiu o limite de uso." };
  }
  if (subtotal < coupon.minSubtotal) {
    return { ok: false as const, error: `O pedido mínimo para este cupom é ${formatBRL(coupon.minSubtotal)}.` };
  }
  if (coupon.type === "PERCENT") {
    if (coupon.value < 1 || coupon.value > 100) return { ok: false as const, error: "Cupom percentual inválido." };
    return { ok: true as const, discount: Math.min(subtotal, Math.floor((subtotal * coupon.value) / 100)) };
  }
  if (coupon.type === "FIXED") {
    if (coupon.value < 1) return { ok: false as const, error: "Cupom de valor fixo inválido." };
    return { ok: true as const, discount: Math.min(subtotal, coupon.value) };
  }
  return { ok: false as const, error: "Tipo de cupom inválido." };
}
