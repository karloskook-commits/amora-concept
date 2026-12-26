import type { Prisma } from "@/generated/prisma/client";

export function normalizeBrand(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().replace(/\s+/g, " ").toUpperCase();
}
export function skuKey(value: string) { return value.trim().toUpperCase(); }
export function brandPrefix(value: string) {
  return normalizeBrand(value).replace(/[^A-Z0-9]/g, "").slice(0, 3) || "MAR";
}
export function formatBrandSku(prefix: string, number: number) {
  return prefix + "-" + String(number).padStart(4, "0");
}
export class CatalogError extends Error {}

export async function registerBrand(tx: Prisma.TransactionClient, value: string) {
  const name = value.trim().replace(/\s+/g, " ");
  const normalizedName = normalizeBrand(name);
  if (!normalizedName || name.length < 2 || name.length > 80) throw new CatalogError("Informe uma marca válida.");
  const existing = await tx.brand.findUnique({ where: { normalizedName } });
  if (existing) return existing;
  const base = brandPrefix(name);
  for (let i = 1; i < 10000; i++) {
    const prefix = i === 1 ? base : base + i;
    if (await tx.brand.findUnique({ where: { prefix } })) continue;
    return tx.brand.create({ data: { name, normalizedName, prefix } });
  }
  throw new CatalogError("Não foi possível gerar um código de marca.");
}

type BrandCode = { id: string; prefix: string };
export async function reserveProductSku(tx: Prisma.TransactionClient, productId: string, brand: BrandCode | null,
  requested: string, previous?: string) {
  // Existing SKU is left byte-for-byte unchanged, including legacy formats.
  if (previous !== undefined && (!requested || requested === previous)) return previous;
  if (!brand) throw new CatalogError("Selecione uma marca para cadastrar ou alterar o SKU.");
  if (requested) {
    const code = skuKey(requested);
    if (!code.startsWith(brand.prefix + "-") || !/^[A-Z0-9]+-[A-Z0-9][A-Z0-9._/-]*$/.test(code) || code.length > 100)
      throw new CatalogError("O SKU deve começar com " + brand.prefix + "- e usar letras, números ou . _ / -.");
    const reservation = await tx.skuReservation.findUnique({ where: { code } });
    if (reservation && reservation.productId !== productId)
      throw new CatalogError("Este SKU já pertenceu a outra peça e não pode ser reutilizado.");
    if (!reservation) await tx.skuReservation.create({ data: { code, productId } });
    return code;
  }
  // Counter and reservation are written in the SAME transaction as the product.
  // A previously used SKU remains reserved even after deletion or a manual edit.
  for (let i = 0; i < 10000; i++) {
    const updated = await tx.brand.updateMany({
      where: { id: brand.id, nextNumber: { lt: 2147483647 } },
      data: { nextNumber: { increment: 1 } },
    });
    if (!updated.count) throw new CatalogError("A sequência desta marca chegou ao limite.");
    const counter = await tx.brand.findUniqueOrThrow({ where: { id: brand.id }, select: { nextNumber: true } });
    const code = formatBrandSku(brand.prefix, counter.nextNumber - 1);
    if (await tx.skuReservation.findUnique({ where: { code } })) continue;
    await tx.skuReservation.create({ data: { code, productId } });
    return code;
  }
  throw new CatalogError("Muitos códigos já reservados. Informe um SKU manual desta marca.");
}
