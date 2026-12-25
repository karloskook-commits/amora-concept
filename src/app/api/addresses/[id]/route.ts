import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { currentUser } from "@/lib/auth";
import { addressInput } from "@/lib/address-input";
import { ensurePrimary } from "@/lib/address-book";

type Context = { params: Promise<{ id: string }> };
export async function PATCH(request: NextRequest, context: Context) {
  const user = await currentUser();
  if (!user?.active) return NextResponse.json({ error: "Entre na sua conta." }, { status: 401 });
  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  const primaryOnly = body?.action === "makePrimary";
  const parsed = addressInput.safeParse(body);
  if (!primaryOnly && !parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || "Confira o endereço." }, { status: 400 });
  try {
    const result = await prisma.$transaction(async tx => {
      const existing = await tx.address.findFirst({ where: { id, userId: user.id } });
      if (!existing) return null;
      if (!primaryOnly && parsed.success) {
        await tx.address.updateMany({
          where: { id, userId: user.id },
          data: { ...parsed.data, isPrimary: existing.isPrimary },
        });
      }
      const makePrimary = primaryOnly || (parsed.success && parsed.data.isPrimary);
      const addresses = await ensurePrimary(tx, user.id, makePrimary ? id : undefined);
      return { address: addresses.find(a => a.id === id), addresses };
    });
    if (!result) return NextResponse.json({ error: "Endereço não encontrado na sua conta." }, { status: 404 });
    return NextResponse.json(result);
  } catch { return NextResponse.json({ error: "Não foi possível atualizar o endereço." }, { status: 500 }); }
}
export async function DELETE(_request: NextRequest, context: Context) {
  const user = await currentUser();
  if (!user?.active) return NextResponse.json({ error: "Entre na sua conta." }, { status: 401 });
  const { id } = await context.params;
  try {
    const result = await prisma.$transaction(async tx => {
      const removed = await tx.address.deleteMany({ where: { id, userId: user.id } });
      if (!removed.count) return null;
      return { addresses: await ensurePrimary(tx, user.id) };
    });
    if (!result) return NextResponse.json({ error: "Endereço não encontrado na sua conta." }, { status: 404 });
    return NextResponse.json(result);
  } catch { return NextResponse.json({ error: "Não foi possível excluir o endereço." }, { status: 500 }); }
}
