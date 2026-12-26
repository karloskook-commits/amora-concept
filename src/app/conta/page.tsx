"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { money } from "@/lib/money";
import { startVisiblePolling } from "@/lib/visible-polling";
import { paymentTestLabel } from "@/lib/payment-labels";
import { labelOf } from "@/lib/format";
import PixPaymentPanel from "@/components/PixPaymentPanel";
import type { PixDetails } from "@/lib/mp-live-core";
import AddressBook, { type Address } from "@/components/AddressBook";

type User = { name: string; email: string; phone: string; active: boolean };
type Order = { id: string; number: number; status: string; paymentStatus: string; paymentMethod?: string; paymentChannel?: "pro" | "pix"; paymentReview?: boolean; totalCents: number; shippingCents: number; shippingName: string; mpPreferenceId?: string; createdAt: string; items: { productName: string; size: string; color: string; quantity: number }[] };
export default function AccountPage() {
  const [user,setUser] = useState<User | null>(null);
  const [orders,setOrders] = useState<Order[]>([]);
  const [addresses,setAddresses] = useState<Address[]>([]);
  const [message,setMessage] = useState("");
  const [liveMessageId,setLiveMessageId] = useState("");
  const [loading,setLoading] = useState(true);
  const [checking,setChecking] = useState("");
  const [cancelId,setCancelId] = useState("");
  const [liveLinks,setLiveLinks] = useState<Record<string,string>>({});
  const [pixPanels,setPixPanels] = useState<Record<string,PixDetails>>({});
  const [retry,setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const options = { cache: "no-store" as const, signal: controller.signal };
    setLoading(true); setMessage(""); setLiveMessageId(""); setPixPanels({});
    async function load() {
      try {
        const r = await fetch("/api/auth/me", options), data = await r.json();
        if (!r.ok) throw new Error("Não foi possível verificar sua conta.");
        if (!data.user?.active) { setUser(null); return; }
        setUser(data.user);
        const [ar,or] = await Promise.all([fetch("/api/addresses", options),fetch("/api/orders?mine=1", options)]);
        const [a,o] = await Promise.all([ar.json(),or.json()]);
        if (!ar.ok || !or.ok) throw new Error(a.error || o.error || "Não foi possível carregar sua conta.");
        if (!controller.signal.aborted) { setAddresses(a.addresses || []); setOrders(o.orders || []); }
      } catch (e) { if (!controller.signal.aborted) setMessage(e instanceof Error ? e.message : "Falha ao carregar a conta."); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    }
    void load();
    return () => controller.abort();
  },[retry]);
  // The account is loaded asynchronously, so the hash target may not exist
  // when the browser first opens /conta#pedidos.
  useEffect(() => {
    if (loading || !user) return;
    const scrollToSection = () => {
      if (window.location.hash === "#pedidos" || window.location.hash === "#enderecos")
        document.getElementById(window.location.hash.slice(1))?.scrollIntoView({ block: "start" });
    };
    const frame = window.requestAnimationFrame(scrollToSection);
    window.addEventListener("hashchange", scrollToSection);
    return () => { window.cancelAnimationFrame(frame); window.removeEventListener("hashchange", scrollToSection); };
  }, [loading, user]);
  // Refresh our own read-only order list while a real payment is pending.
  // The signed webhook changes the payment state, never this browser timer.
  const pendingLive = orders.some(o => o.id.startsWith("mp-live-") &&
    o.status === "AGUARDANDO_PAGAMENTO" && o.paymentStatus === "PENDENTE");
  useEffect(() => {
    if (loading || !user || !pendingLive || checking) return;
    return startVisiblePolling(async signal => {
      const r = await fetch("/api/orders?mine=1", { cache: "no-store", signal });
      const d = await r.json();
      if (r.ok && Array.isArray(d.orders) && !signal.aborted) {
        const list = d.orders as Order[];
        setOrders(list);
        // Retain only currently unpaid, verified Pix panels and checkout links.
        const openIds = new Set(list.filter(o => o.status === "AGUARDANDO_PAGAMENTO" &&
          o.paymentStatus === "PENDENTE" && !o.paymentReview).map(o => o.id));
        setPixPanels(old => Object.fromEntries(Object.entries(old).filter(([id]) => openIds.has(id))));
        setLiveLinks(old => Object.fromEntries(Object.entries(old).filter(([id]) => openIds.has(id))));
      }
    });
  }, [loading, user, pendingLive, checking]);
  async function check(id: string) {
    setChecking(id);setMessage("");setLiveMessageId("");
    try {
      const r = await fetch(`/api/payments/test/${id}`,{method:"POST"});
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Falha ao consultar o teste.");
      setOrders(old => old.map(o => o.id === id ? {...o,paymentStatus:d.paymentStatus,paymentMethod:d.paymentMethod} : o));
      setMessage("Resultado do teste atualizado.");
    } catch(e) { setMessage(e instanceof Error ? e.message : "Falha ao consultar."); }
    finally { setChecking(""); }
  }
  async function liveAction(id: string, action: "check" | "resume" | "cancel") {
    if (checking) return;
    setChecking(id); setMessage(""); setLiveMessageId(""); setCancelId("");
    try {
      const r = await fetch("/api/payments/live/" + id, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action })
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Não foi possível consultar a cobrança.");
      setOrders(old => old.map(o => o.id === id ? { ...o, status: d.status, paymentStatus: d.paymentStatus, paymentMethod: d.paymentMethod, paymentReview: d.review === true } : o));
      setLiveLinks(old => {
        const next = { ...old }; delete next[id];
        if (action === "resume" && typeof d.checkoutUrl === "string") next[id] = d.checkoutUrl;
        return next;
      });
      setPixPanels(old => {
        const next = { ...old }; delete next[id];
        if (d.pix && !d.review && d.paymentStatus === "PENDENTE") next[id] = d.pix;
        return next;
      });
      setLiveMessageId(id);
      setMessage(d.review || d.paymentStatus === "REVISAO" ? "Pagamento em conferência. Não pague novamente; fale com a loja." :
        d.paymentStatus === "APROVADO" ? "Pagamento confirmado!" :
        d.status === "CANCELADO" ? "Pedido encerrado pelo Mercado Pago." :
        d.notice ? d.notice :
        d.paymentStatus === "PENDENTE" && d.paymentMethod === "PIX" ? "Aguardando pagamento via Pix. Se já pagou, aguarde a confirmação automática. Não pague novamente." :
        d.checkoutUrl ? "Checkout disponível no pedido. Clique em Pagar com Mercado Pago." :
        "Aguardando confirmação automática do Mercado Pago.");
      if (action === "resume" && typeof d.checkoutUrl === "string" && d.checkoutUrl)
        window.location.assign(d.checkoutUrl);
    } catch(e) { setPixPanels(old => { const next = {...old}; delete next[id]; return next; }); setMessage(e instanceof Error ? e.message : "Falha ao consultar pagamento."); }
    finally { setChecking(""); }
  }
  const messageOrder = orders.find(o => o.id === liveMessageId);
  const feedback = !messageOrder ? message :
    messageOrder.paymentStatus === "APROVADO" ? "Pagamento confirmado!" :
    messageOrder.paymentStatus === "REVISAO" ? "Pagamento em conferência. Não pague novamente; fale com a loja." :
    messageOrder.status === "CANCELADO" ? "Pedido encerrado pelo Mercado Pago." : message;
  if (loading) return <section className="section page-container"><h1>Minha conta</h1><p role="status">Carregando...</p></section>;
  if (!user) return <section className="section page-container"><h1>Minha conta</h1>{message && <p role="alert">{message}</p>}<p>Entre para consultar seus pedidos e endereços.</p><Link className="button" href="/login">Entrar</Link></section>;
  return <section className="section page-container">
    <nav aria-label="Localização atual" style={{ marginBottom: 20 }}><Link href="/">Início</Link> › <span aria-current="page">Minha conta</span></nav>
    <span className="eyebrow">ÁREA DO CLIENTE</span><h1 className="page-title">Olá, {user.name}</h1>
    {feedback && <p className="notice-card" role="status">{feedback} <button type="button" className="button button-outline button-small" onClick={() => setRetry(n=>n+1)}>Atualizar conta</button></p>}
    <nav aria-label="Seções da minha conta" style={{ display: "flex", flexWrap: "wrap", gap: 10, marginBottom: 20 }}>
      <Link className="button button-outline" href="#pedidos">Meus pedidos</Link>
      <Link className="button button-outline" href="#enderecos">Meus endereços</Link>
    </nav>
    <div className="account-grid">
      <div className="panel-card"><h2>Meus dados</h2><p>{user.name}</p><p>{user.email}</p><p>{user.phone}</p><Link className="button button-outline" href="/favoritos">Ver meus favoritos</Link></div>
      <div className="panel-card" id="enderecos" style={{ scrollMarginTop: 180 }}><h2>Meus endereços</h2><AddressBook addresses={addresses} user={user} onChange={list => setAddresses(list)}/><p style={{marginTop:14}}><Link className="button button-outline" href="/carrinho">Voltar à sacola</Link></p></div>
    </div>
    <div className="panel-card orders-panel" id="pedidos" style={{ scrollMarginTop: 180 }}><h2>Meus pedidos</h2>
      {orders.length ? orders.map(o => <div className="order-row" key={o.id}><div>
        <strong>{o.status === "TESTE" ? "Teste" : "Pedido"} #{o.number}</strong><small>{new Date(o.createdAt).toLocaleDateString("pt-BR")} · {o.status === "TESTE" ? paymentTestLabel(o.paymentStatus) : labelOf(o.status)}</small>
        <small>{o.items.map(i=>`${i.productName} (${i.size}/${i.color}) × ${i.quantity}`).join(", ")}</small>
        <small>{o.shippingName} · Frete {money(o.shippingCents)}</small>
        {o.status === "TESTE" && <><small>Simulação: não será enviada.</small><button type="button" className="button button-outline button-small" disabled={!!checking || !o.mpPreferenceId} onClick={()=>check(o.id)}>{checking===o.id ? "Consultando..." : "Consultar resultado do teste"}</button></>}
        {o.id.startsWith("mp-live-") && <>
          <small>Pagamento: {labelOf(o.paymentStatus)}{o.paymentMethod ? " · " + labelOf(o.paymentMethod) : ""}</small>
          {o.status === "AGUARDANDO_PAGAMENTO" && o.paymentStatus === "PENDENTE" && o.paymentMethod === "PIX" &&
            <small role="status">Aguardando pagamento via Pix. Atualizamos o status automaticamente nesta página; se já pagou, não pague novamente.</small>}
          {o.paymentStatus === "APROVADO" && <small role="status">Pagamento confirmado pelo Mercado Pago.</small>}
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 10 }}>
            {o.status === "AGUARDANDO_PAGAMENTO" && o.paymentStatus === "PENDENTE" && <>
              <button type="button" className="button button-outline button-small" disabled={!!checking} onClick={() => liveAction(o.id, "resume")}>{o.paymentChannel === "pix" ? "Ver QR Code / Pix" : o.paymentMethod === "PIX" ? "Consultar Pix anterior" : "Pagar / retomar pagamento"}</button>
              {liveLinks[o.id] && <a className="button button-small" href={liveLinks[o.id]}>Pagar com Mercado Pago</a>}
              {cancelId !== o.id ? <button type="button" className="button button-outline button-small" disabled={!!checking || !o.mpPreferenceId} onClick={() => setCancelId(o.id)}>Solicitar cancelamento</button> : <>
                <span>Cancelar esta compra?</span>
                <button type="button" className="button button-small" disabled={!!checking} onClick={() => liveAction(o.id, "cancel")}>Confirmar cancelamento</button>
                <button type="button" className="button button-outline button-small" onClick={() => setCancelId("")}>Voltar</button>
              </>}
            </>}
            <button type="button" className="button button-outline button-small" disabled={!!checking} onClick={() => liveAction(o.id, "check")}>{checking===o.id ? "Consultando..." : "Consultar pagamento"}</button>
          </div>
          {o.paymentChannel === "pix" && o.status === "AGUARDANDO_PAGAMENTO" && o.paymentStatus === "PENDENTE" && !o.paymentReview && pixPanels[o.id] &&
            <PixPaymentPanel pix={pixPanels[o.id]} totalCents={o.totalCents}/>}
        </>}
      </div><strong>{money(o.totalCents)}</strong></div>) : <p>Você ainda não realizou pedidos.</p>}
    </div>
  </section>;
}
