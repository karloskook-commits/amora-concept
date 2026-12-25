import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { liveConfig } from "@/lib/mp-live-config";
import { liveProvider } from "@/lib/mp-live-provider";
import { applyLiveRemote } from "@/lib/mp-live-order";
import { verifyWebhookSignature } from "@/lib/mp-webhook-test-core";
import { validRealOrderReference } from "@/lib/inventory-rules";

export const runtime = "nodejs";
export async function POST(request: NextRequest) {
  // Reconciliation remains enabled when new checkout creation is paused.
  const config = liveConfig();
  if (!config) return NextResponse.json({ error: "Webhook de produção não configurado." }, { status: 503 });
  const query = request.nextUrl.searchParams;
  const dataId = query.get("data.id") || "";
  if (query.getAll("data.id").length !== 1 || !verifyWebhookSignature({
    dataId, requestId: request.headers.get("x-request-id"), signature: request.headers.get("x-signature"),
    secret: config.secret,
  })) return NextResponse.json({ error: "Assinatura inválida." }, { status: 401 });
  const remoteId = dataId.toUpperCase();
  if (query.get("type") !== "order" || !validRealOrderReference(remoteId)) return NextResponse.json({ received: true, ignored: true });
  try {
    // Do not trust event body, live_mode, redirect parameters or status from browser.
    const raw = await liveProvider(config).get(remoteId);
    const result = await applyLiveRemote(prisma, raw, config, remoteId);
    return NextResponse.json({ received: true, ...(result ? { reconciled: true } : { ignored: true }) });
  } catch {
    console.warn("Webhook Mercado Pago produção: falha de conciliação.");
    return NextResponse.json({ error: "Não foi possível conciliar a notificação." }, { status: 503 });
  }
}
