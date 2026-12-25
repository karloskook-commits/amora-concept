import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { currentUser } from "@/lib/auth";
import { addressInput } from "@/lib/address-input";
import { ensurePrimary, listAddresses } from "@/lib/address-book";

export async function GET() {
  const user = await currentUser();
  if (!user?.active) return NextResponse.json({ error: "Entre na sua conta." }, { status: 401 });
  try {
    const addresses = await listAddresses(prisma, user.id);
    return NextResponse.json({ addresses }, { headers: { "Cache-Control": "no-store" } });
  } catch { return NextResponse.json({ error: "Não foi possível carregar os endereços." }, { status: 500 }); }
}

export async function POST(request: NextRequest) {
  const user = await currentUser();
  if (!user?.active) return NextResponse.json({ error: "Entre novamente na sua conta." }, { status: 401 });
  const parsed = addressInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || "Confira os dados do endereço." }, { status: 400 });
  try {
    const result = await prisma.$transaction(async tx => {
      const address = await tx.address.create({ data: { ...parsed.data, isPrimary: false, userId: user.id } });
      const addresses = await ensurePrimary(tx, user.id, parsed.data.isPrimary ? address.id : undefined);
      return { address: addresses.find(a => a.id === address.id), addresses };
    });
    return NextResponse.json(result, { status: 201 });
  } catch { return NextResponse.json({ error: "Não foi possível salvar o endereço. Tente novamente." }, { status: 500 }); }
}
