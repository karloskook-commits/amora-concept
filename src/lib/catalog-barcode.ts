import { randomUUID } from "node:crypto";
/** Código interno, não é GTIN/EAN comercial. */
export function variantBarcode(requested: string, existing?: string | null): string {
  return requested || existing || "AC-" + randomUUID().replace(/-/g, "").slice(0, 20).toUpperCase();
}
