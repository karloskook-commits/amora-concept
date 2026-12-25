import type { Prisma } from "@/generated/prisma/client";

export function listAddresses(tx: Prisma.TransactionClient, userId: string) {
  return tx.address.findMany({ where: { userId }, orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }, { id: "asc" }] });
}

// A conta deve ter exatamente um principal quando tem pelo menos um endereço.
export async function ensurePrimary(tx: Prisma.TransactionClient, userId: string, preferredId?: string) {
  const list = await listAddresses(tx, userId);
  const chosen = (preferredId && list.find(x => x.id === preferredId)) || list.find(x => x.isPrimary) || list[0];
  if (chosen) {
    await tx.address.updateMany({ where: { userId, isPrimary: true, id: { not: chosen.id } }, data: { isPrimary: false } });
    if (!chosen.isPrimary) await tx.address.updateMany({ where: { id: chosen.id, userId }, data: { isPrimary: true } });
  }
  return listAddresses(tx, userId);
}
