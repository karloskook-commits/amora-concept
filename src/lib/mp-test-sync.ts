import { prisma } from "@/lib/prisma";
import { getTestOrder } from "@/lib/mp-test";
import { validTestId, verifyTestOrder, testStatus } from "@/lib/mp-test-core";

// Both the authenticated customer query and the signed webhook use the same
// reconciliation function. A webhook body is never a proof of payment.
export async function reconcileTestOrder(id: string, remoteId: string, userId: string) {
  if (!validTestId(remoteId)) throw new Error("Identificador de teste inválido.");
  for (let retry = 0; retry < 2; retry++) {
    const where = {
      id, userId, status: "TESTE", stockReserved: false, mpPreferenceId: remoteId,
    };
    const order = await prisma.order.findFirst({ where });
    if (!order) throw new Error("Order de teste não encontrada.");
    const remote = await getTestOrder(remoteId);
    verifyTestOrder(remote, id, order.totalCents, remoteId);
    const paymentStatus = testStatus(remote, order.totalCents);
    const paymentMethod = remote.transactions?.payments?.find(
      p => p.status === "processed" && p.status_detail === "accredited"
    )?.payment_method?.type;
    // A concurrent reconciliation must not overwrite a more recent snapshot.
    // Retrying re-reads both the local row and the provider.
    const result = await prisma.order.updateMany({
      where: { ...where, updatedAt: order.updatedAt, paymentStatus: order.paymentStatus },
      data: { paymentStatus, ...(paymentMethod ? { paymentMethod } : {}) },
    });
    if (result.count === 1) return { id, paymentStatus, paymentMethod };
  }
  throw new Error("O pedido mudou durante a consulta. Tente novamente.");
}
