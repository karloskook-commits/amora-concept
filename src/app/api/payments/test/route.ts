import { ACCOUNT_CHANGED_MESSAGE, EXPECTED_ACCOUNT_HEADER, expectedAccountMatches } from "@/lib/session-identity";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { currentUser } from "@/lib/auth";
import { loadCheckout, orderInput } from "@/lib/shipping";
import { matchQuote, readQuote } from "@/lib/shipping-core";
import { storeShipping } from "@/lib/shipping-config";
import { createTestOrder, getTestOrder, paymentTestEnabled } from "@/lib/mp-test";
import { localTestId, safeCheckoutUrl, verifyTestOrder, testStatus } from "@/lib/mp-test-core";

export async function GET() {
  return NextResponse.json({ enabled: paymentTestEnabled() }, { headers: { "Cache-Control": "no-store" } });
}
export async function POST(request: NextRequest) {
  const user = await currentUser();
  if (!user?.active) return NextResponse.json({ error: "Entre na sua conta." }, { status: 401 });
  if (!expectedAccountMatches(request.headers.get(EXPECTED_ACCOUNT_HEADER), user.id))
    return NextResponse.json({ error: ACCOUNT_CHANGED_MESSAGE }, { status: 409 });
  if (!paymentTestEnabled()) return NextResponse.json({ error: "Pagamento de teste ainda não configurado." }, { status: 503 });
  const parsed = orderInput.and(z.object({ attemptId: z.uuid() })).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Confira a cotação e os produtos." }, { status: 400 });
  try {
    const data = parsed.data;
    const quote = readQuote(data.quoteToken, process.env.AUTH_SECRET || "");
    if ((quote.option.provider === "RETIRADA") !== (data.mode === "pickup")) throw new Error("Calcule o frete novamente.");
    const id = localTestId(user.id, data.attemptId);
    const order = await prisma.$transaction(async tx => {
      const checkout = await loadCheckout(user.id, data, tx);
      matchQuote(quote, checkout.identity);
      if (quote.expiresAt <= Date.now()) throw new Error("A cotação expirou. Calcule novamente.");
      const total = checkout.subtotal + quote.option.priceCents;
      if (!Number.isSafeInteger(total) || total <= 0 || total > 2147483647) throw new Error("Total inválido para o teste.");
      const snapshot = checkout.address ? JSON.stringify(checkout.address) : JSON.stringify({
        label: "Retirada na loja", recipient: user.name, phone: user.phone,
        street: "Rua 2 de Dezembro", number: "", neighborhood: "Tauá-Mirim", city: "Coari",
        state: "AM", zipCode: storeShipping.originZip, pickup: true,
      });
      const previous = await tx.order.findUnique({ where: { id }, include: { items: true } });
      if (previous) {
        if (previous.userId !== user.id || previous.status !== "TESTE" || previous.totalCents !== total ||
          previous.addressSnapshot !== snapshot || previous.shippingCents !== quote.option.priceCents ||
          previous.shippingProvider !== quote.option.provider || previous.shippingName !== quote.option.serviceName ||
          previous.items.length !== checkout.orderLines.length || previous.items.some(item => !checkout.orderLines.some(line =>
            item.variantId === line.variantId && item.quantity === line.quantity && item.unitCents === line.unitCents))) {
          throw new Error("A tentativa mudou. Recalcule a cotação para iniciar outro teste.");
        }
        return previous;
      }
      const counter = await tx.orderCounter.upsert({ where: { id: "orders" }, update: { value: { increment: 1 } }, create: { id: "orders", value: 1001 } });
      return tx.order.create({
        data: {
          id, number: counter.value, userId: user.id, status: "TESTE", paymentStatus: "TESTE_PENDENTE",
          subtotalCents: checkout.subtotal, shippingCents: quote.option.priceCents, totalCents: total,
          shippingProvider: quote.option.provider, shippingName: quote.option.serviceName,
          shippingMinDays: quote.option.minDays, shippingMaxDays: quote.option.maxDays, addressSnapshot: snapshot,
          stockReserved: false, items: { create: checkout.orderLines },
        }, include: { items: true },
      });
    });
    // O campo legado mpPreferenceId guarda o ID da Orders API apenas neste fluxo de teste.
    // Não cria/autoriza captura real e não altera estoque ou status de vendas.
    const remote = order.mpPreferenceId ? await getTestOrder(order.mpPreferenceId) : await createTestOrder(order, user.email);
    verifyTestOrder(remote, order.id, order.totalCents, order.mpPreferenceId || undefined);
    const checkoutUrl = safeCheckoutUrl(remote);
    const paymentStatus = testStatus(remote, order.totalCents);
    await prisma.order.updateMany({ where: { id: order.id, userId: user.id, status: "TESTE" }, data: {
      mpPreferenceId: remote.id, paymentStatus,
    } });
    return NextResponse.json({ id: order.id, number: order.number, paymentStatus, checkoutUrl }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Não foi possível iniciar o pagamento de teste." }, { status: 400 });
  }
}
