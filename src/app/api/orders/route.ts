import { ACCOUNT_CHANGED_MESSAGE, EXPECTED_ACCOUNT_HEADER, expectedAccountMatches } from "@/lib/session-identity";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { currentUser, requireAdmin } from "@/lib/auth";
import { loadCheckout, orderInput } from "@/lib/shipping";
import { matchQuote, readQuote } from "@/lib/shipping-core";
import { storeShipping } from "@/lib/shipping-config";
import { legacyCheckoutBlocked, orderChannel } from "@/lib/mp-live-config";

export async function GET(request: NextRequest) {
  const admin = await requireAdmin();
  const user = admin || await currentUser();
  if (!user?.active) return NextResponse.json({ error: "Entre na sua conta." }, { status: 401 });
  const orders = await prisma.order.findMany({
    where: admin && request.nextUrl.searchParams.get("mine") !== "1" ? {} : { userId: user.id },
    include: { items: true, user: { select: { name: true, email: true } } },
    orderBy: { createdAt: "desc" },
  });
  return NextResponse.json({ orders: orders.map(order => ({ ...order, paymentChannel: order.id.startsWith("mp-live-") ? orderChannel(order.addressSnapshot) : null, paymentReview: order.id.startsWith("mp-live-") && JSON.parse(order.addressSnapshot)?._mp?.review === true })) }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest) {
  if (legacyCheckoutBlocked()) return NextResponse.json({ error: "Pedidos reais devem ser iniciados pelo checkout seguro de pagamento." }, { status: 503 });
  const user = await currentUser();
  if (!user?.active) return NextResponse.json({ error: "É necessário entrar ou criar uma conta para comprar." }, { status: 401 });
  if (!expectedAccountMatches(request.headers.get(EXPECTED_ACCOUNT_HEADER), user.id))
    return NextResponse.json({ error: ACCOUNT_CHANGED_MESSAGE }, { status: 409 });
  const parsed = orderInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Confira a sacola, o endereço e a opção de frete." }, { status: 400 });
  try {
    const data = parsed.data;
    const quote = readQuote(data.quoteToken, process.env.AUTH_SECRET || "");
    if (quote.option.provider === "MELHOR_ENVIO_TESTE")
      throw new Error("Esta cotação é de teste (Sandbox). Não pode registrar um pedido real.");
    if ((quote.option.provider === "RETIRADA") !== (data.mode === "pickup"))
      throw new Error("A modalidade mudou. Calcule o frete novamente.");
    const order = await prisma.$transaction(async tx => {
      const checkout = await loadCheckout(user.id, data, tx);
      matchQuote(quote, checkout.identity);
      if (quote.expiresAt <= Date.now()) throw new Error("A cotação expirou. Calcule novamente.");
      const shippingCents = quote.option.priceCents;
      const totalCents = checkout.subtotal + shippingCents;
      if (!Number.isSafeInteger(totalCents) || totalCents < 0 || totalCents > 2147483647)
        throw new Error("O total do pedido está fora do limite permitido.");
      const addressSnapshot = checkout.address ? JSON.stringify(checkout.address) : JSON.stringify({
        label: "Retirada na loja", recipient: user.name, phone: user.phone,
        street: "Rua 2 de Dezembro", number: "", neighborhood: "Tauá-Mirim", city: "Coari",
        state: "AM", zipCode: storeShipping.originZip, pickup: true,
      });
      const counter = await tx.orderCounter.upsert({
        where: { id: "orders" }, update: { value: { increment: 1 } }, create: { id: "orders", value: 1001 },
      });
      return tx.order.create({
        data: {
          number: counter.value, userId: user.id, subtotalCents: checkout.subtotal, shippingCents, totalCents,
          shippingProvider: quote.option.provider, shippingName: quote.option.serviceName,
          shippingMinDays: quote.option.minDays, shippingMaxDays: quote.option.maxDays,
          addressSnapshot, stockReserved: false, items: { create: checkout.orderLines },
        },
        include: { items: true },
      });
    });
    return NextResponse.json({ order, notice: "Aguardando pagamento. O pagamento online ainda não foi integrado." }, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Não foi possível criar o pedido." }, { status: 400 });
  }
}
