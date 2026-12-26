import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { currentUser } from "@/lib/auth";
import { paymentConfig, paymentEnabled, orderChannel, LIVE_ORIGIN } from "@/lib/mp-live-config";
import { liveProvider } from "@/lib/mp-live-provider";
import { applyLiveRemote, cancelLiveOrder, isLiveLocalId, resumeLiveOrder } from "@/lib/mp-live-order";

export const runtime = "nodejs";
const headers = { "Cache-Control": "no-store" };
export async function POST(request: NextRequest, context: { params: Promise<{id: string}> }) {
  if (request.headers.get("origin") !== LIVE_ORIGIN) return NextResponse.json({ error: "Origem inválida." }, { status: 403 });
  const user = await currentUser();
  if (!user?.active) return NextResponse.json({ error: "Entre na sua conta." }, { status: 401 });
  const { id } = await context.params;
  if (!isLiveLocalId(id)) return NextResponse.json({ error: "Pedido não encontrado." }, { status: 404 });
  const parse = z.object({ action: z.enum(["check", "resume", "cancel"]) }).safeParse(await request.json().catch(() => null));
  if (!parse.success) return NextResponse.json({ error: "Ação inválida." }, { status: 400 });
  const action = parse.data.action;
  const order = await prisma.order.findFirst({
    where: { id, ...(user.role === "ADMIN" && action !== "resume" ? {} : { userId: user.id }) },
    include: { items: true },
  });
  if (!order) return NextResponse.json({ error: "Pedido não encontrado." }, { status: 404 });
  try {
    const channel = orderChannel(order.addressSnapshot);
    const config = paymentConfig(channel);
    if (!config) return NextResponse.json({ error: "Conciliação de produção não configurada." }, { status: 503, headers });
    const provider = liveProvider(config);
    if (action === "check") {
      if (!order.mpPreferenceId) return NextResponse.json({ error: "A cobrança ainda não foi localizada. Se o pedido acabou de ser registrado, tente Retomar pagamento." }, { status: 409, headers });
      const result = await applyLiveRemote(prisma, await provider.get(order.mpPreferenceId), config, order.mpPreferenceId, id, user.id === order.userId);
      return NextResponse.json(result, { headers });
    }
    if (action === "cancel") return NextResponse.json(await cancelLiveOrder(prisma, order, config, provider), { headers });
    if (!paymentEnabled(channel) && !order.mpPreferenceId) return NextResponse.json({ error: "Novos pagamentos estão pausados. Consulte o resultado ou fale com a loja." }, { status: 503, headers });
    return NextResponse.json(await resumeLiveOrder(prisma, order, config, provider, true), { headers });
  } catch (err) {
    const message = err instanceof Error ? err.message : "";
    const safe = /^(A cobrança|A loja precisa|Somente pedidos|Mercado Pago não confirmou|Não foi possível conectar|A configuração)/.test(message);
    return NextResponse.json({ error: safe ? message : "Não foi possível confirmar o estado do pagamento. Nenhum estoque será devolvido sem confirmação." }, { status: 409, headers });
  }
}
