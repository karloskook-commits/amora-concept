import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { currentUser } from "@/lib/auth";
import { reconcileTestOrder } from "@/lib/mp-test-sync";

export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user?.active) return NextResponse.json({ error: "Entre na sua conta." }, { status: 401 });
  const { id } = await params;
  const order = await prisma.order.findFirst({
    where: { id, userId: user.id, status: "TESTE", stockReserved: false },
  });
  if (!order?.mpPreferenceId) return NextResponse.json({ error: "A order de teste ainda não foi vinculada ao Mercado Pago." }, { status: 404 });
  try {
    const result = await reconcileTestOrder(id, order.mpPreferenceId, user.id);
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Não foi possível consultar o pagamento." }, { status: 400 });
  }
}
