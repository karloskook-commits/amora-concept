import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { paymentTestEnabled } from "@/lib/mp-test";
import { validTestId } from "@/lib/mp-test-core";
import { verifyWebhookSignature } from "@/lib/mp-webhook-test-core";
import { reconcileTestOrder } from "@/lib/mp-test-sync";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const secret = process.env.MERCADO_PAGO_WEBHOOK_TEST_SECRET?.trim() || "";
  if (!paymentTestEnabled() || secret.length < 32) {
    return NextResponse.json({ error: "Webhook de teste não configurado." }, { status: 503 });
  }
  const query = request.nextUrl.searchParams;
  const dataId = query.get("data.id") || "";
  if (query.getAll("data.id").length !== 1 || !verifyWebhookSignature({
    dataId, requestId: request.headers.get("x-request-id"),
    signature: request.headers.get("x-signature"), secret,
  })) {
    return NextResponse.json({ error: "Assinatura inválida." }, { status: 401 });
  }
  // Ignore other topics and real Orders even when a signature is valid.
  const remoteId = dataId.toUpperCase();
  if (query.get("type") !== "order" || !validTestId(remoteId)) {
    return NextResponse.json({ received: true, ignored: true });
  }
  try {
    const matches = await prisma.order.findMany({
      where: { mpPreferenceId: remoteId, status: "TESTE", stockReserved: false },
      select: { id: true, userId: true }, take: 2,
    });
    // An event may arrive before our checkout creation has linked the remote ID.
    // Do not acknowledge such a test event as processed.
    if (matches.length !== 1) {
      return NextResponse.json({ error: "Vínculo de teste indisponível." }, { status: 503 });
    }
    await reconcileTestOrder(matches[0].id, remoteId, matches[0].userId);
    return NextResponse.json({ received: true, updated: true });
  } catch {
    // A retryable failure must never mark any sale approved.
    console.warn("Webhook Mercado Pago teste: falha de reconciliação.");
    return NextResponse.json({ error: "Não foi possível atualizar o teste." }, { status: 503 });
  }
}
