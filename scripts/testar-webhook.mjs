// Run with Node 24: npm run test:webhook
// The script ONLY sends simulated notifications to localhost.
// The receiving endpoint queries the official MP test API for the actual result.
import { createPrismaClient } from "../src/lib/prisma-factory.ts";
import { createHmac, randomUUID } from "node:crypto";
const prisma = createPrismaClient();
async function main() {
  const secret = process.env.MERCADO_PAGO_WEBHOOK_TEST_SECRET?.trim() || "";
  if (secret.length < 32 || process.env.MERCADO_PAGO_TEST_ENABLED !== "true")
    throw new Error("Configure o segredo LOCAL de teste e MERCADO_PAGO_TEST_ENABLED=true no .env.");
  const order = await prisma.order.findFirst({
    where: { status: "TESTE", stockReserved: false, mpPreferenceId: { startsWith: "ORDTST" } },
    orderBy: { createdAt: "desc" },
    select: { id: true, number: true, mpPreferenceId: true, paymentStatus: true },
  });
  if (!order || !/^ORDTST[A-Z0-9]{8,100}$/.test(order.mpPreferenceId || ""))
    throw new Error("Faça uma compra pelo checkout de teste antes de executar o script.");
  const remoteId = order.mpPreferenceId;
  console.log(`Teste #${order.number} — status inicial: ${order.paymentStatus}`);
  const url = new URL("http://localhost:3000/api/payments/test/webhook");
  url.searchParams.set("data.id", remoteId);
  url.searchParams.set("type", "order");
  async function send(valid) {
    const ts = String(Date.now());
    const requestId = randomUUID();
    const manifest = `id:${remoteId.toLowerCase()};request-id:${requestId};ts:${ts};`;
    const hash = valid
      ? createHmac("sha256", secret).update(manifest).digest("hex")
      : "0".repeat(64);
    return fetch(url, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(30000),
      headers: { "Content-Type": "application/json",
        "x-request-id": requestId, "x-signature": `ts=${ts},v1=${hash}` },
      body: JSON.stringify({ type: "order", live_mode: false, data: { id: remoteId } }),
    });
  }
  const invalid = await send(false);
  console.log("Assinatura inválida — HTTP", invalid.status, "(esperado: 401)");
  if (invalid.status !== 401) throw new Error("O teste de rejeição não passou.");
  const valid = await send(true);
  console.log("Assinatura válida — HTTP", valid.status, "(esperado: 200)");
  if (valid.status !== 200 || !(await valid.json()).updated)
    throw new Error("O webhook não conseguiu consultar a order. Confira o terminal do servidor.");
  const duplicate = await send(true);
  console.log("Nova entrega do mesmo evento — HTTP", duplicate.status, "(esperado: 200)");
  if (duplicate.status !== 200 || !(await duplicate.json()).updated)
    throw new Error("O teste de reentrega não passou.");
  const final = await prisma.order.findUnique({
    where: { id: order.id }, select: { status: true, paymentStatus: true, stockReserved: true },
  });
  if (final?.status !== "TESTE" || final.stockReserved) throw new Error("Estado de teste inesperado.");
  console.log("Status no banco:", final.paymentStatus);
  console.log("OK: simulação local concluída. Nenhuma venda real ou reserva de estoque foi criada.");
}
main().catch(error => { console.error("Falha:", error.message); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
