import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { allowedAdminTransitions } from "@/lib/admin-order-rules";

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  if (!(await requireAdmin())) return NextResponse.json({ error: "Acesso restrito." }, { status: 403 });
  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  if (typeof body?.status !== "string") return NextResponse.json({ error: "Status inválido." }, { status: 400 });
  const order = await prisma.order.findUnique({ where: { id } });
  if (!order) return NextResponse.json({ error: "Pedido não encontrado." }, { status: 404 });
  if (!allowedAdminTransitions(order).includes(body.status)) {
    return NextResponse.json({ error: "Esta etapa não pode ser alterada manualmente. Aguarde a confirmação do pagamento ou do cancelamento pelo provedor." }, { status: 409 });
  }
  const changed = await prisma.order.updateMany({
    where: { id, status: order.status, paymentStatus: order.paymentStatus,
      mpPreferenceId: order.mpPreferenceId, stockReserved: order.stockReserved },
    data: { status: body.status, ...(body.status === "CANCELADO" ? { paymentStatus: "CANCELADO" } : {}) },
  });
  if (!changed.count) return NextResponse.json({ error: "O pedido mudou. Atualize a página antes de continuar." }, { status: 409 });
  return NextResponse.json({ order: await prisma.order.findUnique({ where: { id } }) });
}
