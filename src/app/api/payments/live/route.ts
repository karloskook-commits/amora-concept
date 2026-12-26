import { ACCOUNT_CHANGED_MESSAGE, EXPECTED_ACCOUNT_HEADER, expectedAccountMatches } from "@/lib/session-identity";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { currentUser } from "@/lib/auth";
import { paymentConfig, paymentEnabled, liveCheckoutEnabled, pixCheckoutEnabled, legacyCheckoutBlocked } from "@/lib/mp-live-config";
import { liveProvider } from "@/lib/mp-live-provider";
import { localLiveId } from "@/lib/mp-live-core";
import { reserveLiveDraft, resumeLiveOrder } from "@/lib/mp-live-order";
import { loadCheckout, orderInput } from "@/lib/shipping";
import { readQuote, matchQuote } from "@/lib/shipping-core";
import { storeShipping } from "@/lib/shipping-config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };

export async function GET() {
  return NextResponse.json({ enabled: liveCheckoutEnabled(), pixEnabled: pixCheckoutEnabled(), blockLegacy: legacyCheckoutBlocked() }, { headers });
}

export async function POST(request: NextRequest) {
  const user = await currentUser();
  if (!user?.active) return NextResponse.json({ error: "Entre na sua conta para comprar." }, { status: 401 });
  if (!expectedAccountMatches(request.headers.get(EXPECTED_ACCOUNT_HEADER), user.id))
    return NextResponse.json({ error: ACCOUNT_CHANGED_MESSAGE }, { status: 409 });
  const parse = orderInput.and(z.object({ attemptId: z.uuid(), channel: z.enum(["pro", "pix"]).default("pro") })).safeParse(await request.json().catch(() => null));
  if (!parse.success) return NextResponse.json({ error: "Confira a sacola e recalcule o frete." }, { status: 400 });
  const data = parse.data;
  const config = paymentConfig(data.channel);
  if (!config || !paymentEnabled(data.channel)) return NextResponse.json({ error: "Pagamento real ainda não habilitado." }, { status: 503, headers });
  if (request.headers.get("origin") !== config.origin) return NextResponse.json({ error: "Origem inválida." }, { status: 403 });
  const id = localLiveId(user.id, data.attemptId);
  const provider = liveProvider(config);
  // Existing IDs and pending reservations are recovered through the owner's
  // account, without changing a reserved order or reserving the cart again.
  const existing = await prisma.order.findFirst({ where: { id, userId: user.id } });
  if (existing) return NextResponse.json({ error: "Esta tentativa já existe. Consulte Meus pedidos para continuar." }, { status: 409 });
  try {
    const quote = readQuote(data.quoteToken, process.env.AUTH_SECRET || "");
    if (!["MELHOR_ENVIO", "RETIRADA", "ENTREGA_LOCAL"].includes(quote.option.provider) ||
        (quote.option.provider === "RETIRADA") !== (data.mode === "pickup")) {
      return NextResponse.json({ error: "Selecione uma opção de frete real ou retirada." }, { status: 400 });
    }
    // Fail before reserving anything if the credentials point to another seller.
    await provider.assertSeller();
    // Validate within the reservation transaction, not in a browser-supplied total.
    const reserved = await prisma.$transaction(async tx => {
      const checkout = await loadCheckout(user.id, data, tx);
      matchQuote(quote, checkout.identity);
      if (quote.expiresAt <= Date.now()) throw new Error("A cotação expirou. Calcule novamente.");
      const address = checkout.address ?? {
        label: "Retirada na loja", recipient: user.name, phone: user.phone, street: "Rua 2 de Dezembro",
        number: "", neighborhood: "Tauá-Mirim", city: "Coari", state: "AM", zipCode: storeShipping.originZip, pickup: true,
      };
      return reserveLiveDraft(tx, {
        id, userId: user.id, subtotalCents: checkout.subtotal, shippingCents: quote.option.priceCents,
        totalCents: checkout.subtotal + quote.option.priceCents, shippingProvider: quote.option.provider,
        shippingName: quote.option.serviceName, shippingMinDays: quote.option.minDays, shippingMaxDays: quote.option.maxDays,
        addressSnapshot: JSON.stringify(address), items: checkout.orderLines,
      }, user.email, config, data.channel === "pro" && pixCheckoutEnabled());
    }, { maxWait: 10000, timeout: 15000 });
    if (reserved.reused) return NextResponse.json({ error: "Esta tentativa já existe. Consulte Meus pedidos." }, { status: 409 });
    try {
      const result = await resumeLiveOrder(prisma, reserved.order, config, provider, true);
      return NextResponse.json(result, { status: 201, headers });
    } catch {
      // A local reservation has committed. The remote creation might also have
      // succeeded; never release stock or create another order just on timeout.
      return NextResponse.json({ id: reserved.order.id, number: reserved.order.number,
        channel: data.channel, status: reserved.order.status, paymentStatus: reserved.order.paymentStatus, totalCents: reserved.order.totalCents,
        notice: "Pedido reservado. Consulte Meus pedidos para recuperar a cobrança com segurança." }, { status: 202, headers });
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "";
    const safe = /^(Cotação|A cotação|A sacola|Estoque insuficiente|Uma peça|Selecione|Valor da sacola|Você já tem|A credencial|Não foi possível conectar|Mercado Pago não confirmou|Estoque ou valor|Total ou modalidade)/.test(message);
    return NextResponse.json({ error: safe ? message : "Não foi possível reservar o pedido. Confira Meus pedidos antes de tentar novamente." }, { status: 409, headers });
  }
}
