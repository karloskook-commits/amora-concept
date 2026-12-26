"use client";
import { useSession } from "@/components/SessionProvider";

import { useEffect, useState } from "react";
import { money } from "@/lib/money";
import { startVisiblePolling } from "@/lib/visible-polling";
import { paymentTestLabel } from "@/lib/payment-labels";
import { labelOf } from "@/lib/format";
import { allowedAdminTransitions } from "@/lib/admin-order-rules";

type Order = {
  id: string; number: number; status: string; paymentStatus: string; subtotalCents: number; shippingCents: number;
  stockReserved: boolean; mpPreferenceId: string | null;
  shippingProvider: string; shippingName: string; shippingMinDays: number; shippingMaxDays: number;
  addressSnapshot: string; totalCents: number; createdAt: string; user: { name: string; email: string };
  items: { productName: string; quantity: number; size: string; color: string }[];
};
type Snapshot = { recipient?: string; phone?: string; street?: string; number?: string; neighborhood?: string; city?: string; state?: string; zipCode?: string; complement?: string };
function addressOf(value: string): Snapshot | null {
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed && typeof parsed === "object" ? parsed as Snapshot : null;
  } catch { return null; }
}
export default function AdminOrders() {
  const { request } = useSession();
  const [orders, setOrders] = useState<Order[]>([]);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  async function load() {
    try {
      const r = await request("/api/orders", { cache: "no-store" });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Não foi possível carregar os pedidos.");
      setOrders(d.orders || []);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Erro ao carregar pedidos."); }
    finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, []);
  // Keep the admin's list up to date even when a completely new order arrives.
  // Pause polling during manual actions so a read cannot replace a newer result.
  useEffect(() => {
    if (loading || busy) return;
    return startVisiblePolling(async signal => {
      const r = await request("/api/orders", { cache: "no-store", signal });
      const d = await r.json();
      if (r.ok && Array.isArray(d.orders) && !signal.aborted) setOrders(d.orders);
    }, 15000);
  }, [loading, busy, request]);
  async function update(id: string, status: string) {
    setBusy(id); setMessage("");
    try {
      const r = await request(`/api/admin/orders/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Não foi possível atualizar o pedido.");
      await load();
      setMessage("Status atualizado.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Erro ao atualizar o pedido."); }
    finally { setBusy(""); }
  }
  async function checkLive(id: string) {
    setBusy(id); setMessage("");
    try {
      const r = await request("/api/payments/live/" + id, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "check" }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Falha ao consultar o pagamento.");
      await load();
      setMessage(d.review || d.paymentStatus === "REVISAO"
        ? "O Mercado Pago ainda não confirmou uma situação segura para envio. Verifique o estado da cobrança antes de despachar."
        : d.paymentStatus === "APROVADO" ? "Pagamento aprovado automaticamente pelo Mercado Pago."
        : d.status === "CANCELADO" ? "Pedido encerrado pelo Mercado Pago."
        : "Aguardando pagamento do cliente. A confirmação é automática.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Falha ao consultar o pagamento."); }
    finally { setBusy(""); }
  }
  return <section className="section page-container">
    <span className="eyebrow">ADMINISTRAÇÃO</span><h1 className="page-title">Pedidos</h1>
    {message && <p role="status" className="notice-card">{message}</p>}
    {loading ? <p role="status">Carregando pedidos...</p> : orders.map(o => {
      const address = addressOf(o.addressSnapshot);
      const nextStatuses = allowedAdminTransitions(o);
      return <article className="panel-card order-admin-card" key={o.id}>
        <div className="order-admin-head">
          <div><strong>{o.status === "TESTE" ? "Teste" : "Pedido"} #{o.number}</strong><small>{o.user.name} · {o.user.email}</small><small>{new Date(o.createdAt).toLocaleString("pt-BR")}</small></div>
          <strong>{money(o.totalCents)}</strong>
        </div>
        <p>{o.items.map(i => `${i.productName} (${i.size}/${i.color}) × ${i.quantity}`).join(" · ")}</p>
        <div style={{ borderTop: "1px solid var(--line)", paddingTop: 12, marginBottom: 12 }}>
          <strong>{o.shippingName || "Modalidade não informada"}</strong>
          <p>Produtos: {money(o.subtotalCents)} · Frete: {o.shippingProvider === "PENDENTE_CONFIGURACAO" ? "A definir" : money(o.shippingCents)} · Total: {money(o.totalCents)}</p>
          {o.shippingMaxDays > 0 && <p>Prazo estimado: {o.shippingMinDays} a {o.shippingMaxDays} dias úteis após postagem/preparo.</p>}
          {address && <div>
            <strong>{o.shippingProvider === "RETIRADA" ? "Local de retirada" : "Endereço de entrega"}</strong>
            <p>{address.street}{address.number ? `, ${address.number}` : ""}{address.complement ? ` · ${address.complement}` : ""}<br/>{address.neighborhood} · {address.city}/{address.state} · CEP {address.zipCode}</p>
            <p>{address.recipient} · {address.phone}</p>
          </div>}
        </div>
        {o.status === "TESTE" ? <p><strong>Simulação — não despachar.</strong> {paymentTestLabel(o.paymentStatus)}</p> :
        <div>
          <p><strong>Status:</strong> {labelOf(o.status)} · <strong>Pagamento:</strong> {labelOf(o.paymentStatus)}</p>
          {o.id.startsWith("mp-live-") && <button type="button" className="button button-outline button-small" disabled={!!busy} onClick={() => checkLive(o.id)}>Consultar pagamento</button>}
          {nextStatuses.length > 0 ? <label>Próxima etapa<select value={o.status} disabled={!!busy} onChange={e => update(o.id, e.target.value)}>
            <option value={o.status}>{labelOf(o.status)} (atual)</option>
            {nextStatuses.map(s => <option key={s} value={s}>{labelOf(s)}</option>)}
          </select></label> : o.status === "AGUARDANDO_PAGAMENTO" ?
            <small>Aguarde a confirmação segura do pagamento ou cancelamento antes de despachar.</small> : null}
        </div>}
      </article>;
    })}
    {!loading && !orders.length && <p>Nenhum pedido recebido.</p>}
  </section>;
}
