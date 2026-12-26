"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useCart } from "@/components/CartProvider";
import { money } from "@/lib/money";
import { paymentTestLabel } from "@/lib/payment-labels";
import { formatAddressZip } from "@/lib/address-input";
import AddressBook, { type Address } from "@/components/AddressBook";
import PixPaymentPanel from "@/components/PixPaymentPanel";
import type { PixDetails } from "@/lib/mp-live-core";
import styles from "./cart.module.css";
import { storeShipping } from "@/lib/shipping-config";

type DeliveryOption = { provider: string; serviceId: string; serviceName: string; priceCents: number; minDays: number; maxDays: number; token: string };
type QuoteResult = { key: string; subtotalCents: number; expiresAt: number; options: DeliveryOption[] };

type User = { name: string; phone: string; active: boolean };
type PaymentTest = { id: string; number: number; checkoutUrl: string; paymentStatus: string };

function createPaymentAttemptId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));

  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = Array.from(
    bytes,
    byte => byte.toString(16).padStart(2, "0")
  ).join("");

  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20)
  ].join("-");
}

export default function CartPage() {
  const { items, change, remove, clear, ready } = useCart();
  const [user, setUser] = useState<User | null>(null);
  const [accountLoading, setAccountLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [retry, setRetry] = useState(0);
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [addressId, setAddressId] = useState("");
  const [addressBusy, setAddressBusy] = useState(false);
  const [paymentEnabled, setPaymentEnabled] = useState(false);
  const [liveEnabled, setLiveEnabled] = useState(false);
  const [pixEnabled, setPixEnabled] = useState(false);
  const [legacyBlocked, setLegacyBlocked] = useState(true);
  const [liveRegistered, setLiveRegistered] = useState<null | { id: string; number: number; channel: "pro" | "pix"; paymentStatus: string; totalCents: number; checkoutUrl?: string; notice?: string; pix?: PixDetails; review?: boolean }>(null);
  const [payment, setPayment] = useState<PaymentTest | null>(null);
  const [paymentChecking, setPaymentChecking] = useState(false);
  const attempt = useRef<{ token: string; id: string } | null>(null);
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const [completed, setCompleted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<"pickup" | "delivery">("delivery");
  const [quote, setQuote] = useState<QuoteResult | null>(null);
  const [selectedToken, setSelectedToken] = useState("");
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState("");
  const checkoutLock = useRef(false);
  const noticeRef = useRef<HTMLDivElement>(null);

  const total = items.reduce((sum, line) => sum + line.priceCents * line.quantity, 0);
  const selectedAddress = addresses.find(a => a.id === addressId);
  const quoteKey = JSON.stringify([mode, mode === "delivery" ? addressId : null,
    items.map(line => [line.variantId, line.quantity])]);
  const validQuote = quote?.key === quoteKey ? quote : null;
  const selectedOption = validQuote?.options.find(option => option.token === selectedToken);
  const subtotal = validQuote?.subtotalCents ?? total;
  const locked = busy || quoteLoading || addressBusy || paymentChecking;

  useEffect(() => {
    if (!quote) return;
    const timeout = window.setTimeout(() => {
      setQuote(null);
      setSelectedToken("");
      setQuoteError("A cotação expirou. Calcule novamente para continuar.");
    }, Math.max(0, quote.expiresAt - Date.now()));
    return () => window.clearTimeout(timeout);
  }, [quote]);

  function invalidateQuote() {
    setQuote(null);
    setSelectedToken("");
    setQuoteError("");
    setPayment(null);
    attempt.current = null;
  }

  async function calculateShipping() {
    if (!user || !items.length || locked || (mode === "delivery" && !selectedAddress)) return;
    invalidateQuote();
    setQuoteLoading(true);
    setNotice(null);
    try {
      const response = await fetch("/api/shipping/quote", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode, addressId: mode === "delivery" ? addressId : null,
          items: items.map(line => ({ variantId: line.variantId, quantity: line.quantity })),
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível calcular o frete.");
      if (!Array.isArray(data.options) || !data.options.length) throw new Error("Nenhuma opção de entrega disponível.");
      setQuote({ key: quoteKey, subtotalCents: data.subtotalCents, expiresAt: data.expiresAt, options: data.options });
      setSelectedToken(data.options.length === 1 ? data.options[0].token : "");
    } catch (error) {
      setQuoteError(error instanceof Error ? error.message : "Falha ao consultar o frete.");
    } finally { setQuoteLoading(false); }
  }

  useEffect(() => {
    const controller = new AbortController();
    const options = { cache: "no-store" as const, signal: controller.signal };
    setAccountLoading(true);
    setLoadError("");
    async function load() {
      try {
        const response = await fetch("/api/auth/me", options);
        if (!response.ok) throw new Error("Não foi possível verificar sua sessão.");
        const data = await response.json();
        if (controller.signal.aborted) return;
        const current = data.user?.active ? data.user as User : null;
        setUser(current);
        if (!current) {
          setAddresses([]);
          setAddressId("");
          return;
        }
        const liveResponse = await fetch("/api/payments/live", options).catch(() => null);
        if (liveResponse?.ok) {
          const config = await liveResponse.json();
          if (!controller.signal.aborted) {
            setLiveEnabled(config.enabled === true);
            setPixEnabled(config.pixEnabled === true);
            setLegacyBlocked(config.blockLegacy !== false);
          }
        } else {
          if (!controller.signal.aborted) { setLiveEnabled(false); setPixEnabled(false); setLegacyBlocked(true); }
        }
        const configResponse = await fetch("/api/payments/test", options).catch(() => null);
        if (configResponse?.ok) {
          const config = await configResponse.json();
          if (!controller.signal.aborted) setPaymentEnabled(config.enabled === true);
        }
        const addressResponse = await fetch("/api/addresses", options);
        const result = await addressResponse.json();
        if (!addressResponse.ok) throw new Error(result.error || "Não foi possível carregar seus endereços.");
        if (controller.signal.aborted) return;
        const list: Address[] = result.addresses || [];
        setAddresses(list);
        setAddressId(old => list.some(a => a.id === old) ? old : (list.find(a => a.isPrimary)?.id || list[0]?.id || ""));
      } catch (error) {
        if (!controller.signal.aborted) setLoadError(error instanceof Error ? error.message : "Erro ao carregar seus endereços.");
      } finally {
        if (!controller.signal.aborted) setAccountLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [retry]);

  useEffect(() => {
    if (notice) noticeRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [notice]);

  function addressChanged(list: Address[], prefer?: string) {
    setAddresses(list);
    setAddressId(old => prefer && list.some(a => a.id === prefer) ? prefer :
      list.some(a => a.id === old) ? old : (list.find(a => a.isPrimary)?.id || list[0]?.id || ""));
    invalidateQuote();
    setNotice({ text: "Endereços atualizados. Calcule o frete novamente." });
  }

  async function startPayment() {
    if (!paymentEnabled || !user || !selectedOption || !validQuote || !items.length || locked || checkoutLock.current) return;
    checkoutLock.current = true;
    setBusy(true); setNotice(null);
    try {
      const previousAttempt = attempt.current;
      const currentAttempt = previousAttempt && previousAttempt.token === selectedOption.token ? previousAttempt :
        { token: selectedOption.token, id: createPaymentAttemptId() };
      attempt.current = currentAttempt;
      const response = await fetch("/api/payments/test", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode, addressId: mode === "delivery" ? addressId : null, quoteToken: selectedOption.token,
          attemptId: currentAttempt.id,
          items: items.map(line => ({ variantId: line.variantId, quantity: line.quantity })),
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível criar o checkout de teste.");
      setPayment(data);
    } catch (e) { setNotice({ text: e instanceof Error ? e.message : "Falha na conexão com pagamento.", error: true }); }
    finally { setBusy(false); checkoutLock.current = false; }
  }

  async function checkPayment() {
    if (!payment || locked) return;
    setPaymentChecking(true); setNotice(null);
    try {
      const r = await fetch(`/api/payments/test/${payment.id}`, { method: "POST" });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || "Não foi possível verificar.");
      setPayment(old => old ? { ...old, paymentStatus: data.paymentStatus } : null);
    } catch (e) { setNotice({ text: e instanceof Error ? e.message : "Falha ao verificar pagamento.", error: true }); }
    finally { setPaymentChecking(false); }
  }

  async function startLivePayment(channel: "pro" | "pix") {
    if (!(channel === "pix" ? pixEnabled : liveEnabled) || !user || !items.length || !validQuote || !selectedOption ||
        selectedOption.provider === "MELHOR_ENVIO_TESTE" || locked || checkoutLock.current) return;
    checkoutLock.current = true;
    setBusy(true); setNotice(null);
    try {
      const previous = attempt.current;
      const current = previous?.token === selectedOption.token ? previous :
        { token: selectedOption.token, id: createPaymentAttemptId() };
      attempt.current = current;
      const r = await fetch("/api/payments/live", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode, addressId: mode === "delivery" ? addressId : null,
          quoteToken: selectedOption.token, attemptId: current.id, channel,
          items: items.map(line => ({ variantId: line.variantId, quantity: line.quantity })) }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Não foi possível reservar o pedido. Confira Meus pedidos.");
      if (typeof d.id !== "string" || !Number.isSafeInteger(d.number)) throw new Error("Confira Meus pedidos antes de tentar novamente.");
      // Only clear after the backend confirmed a persisted reservation.
      setLiveRegistered({ ...d, channel });
      clear(); setCompleted(true);
      setNotice({ text: d.notice || ("Pedido #" + d.number + " registrado. " + (channel === "pix" ? "Confira o Pix abaixo." : "Conclua o pagamento pelo Mercado Pago.")) });
      // The backend only returns a checkout URL after verifying order identity.
      if (typeof d.checkoutUrl === "string" && d.checkoutUrl) window.location.assign(d.checkoutUrl);
    } catch (e) {
      setNotice({ text: e instanceof Error ? e.message : "Confira Meus pedidos antes de tentar novamente.", error: true });
    } finally { setBusy(false); checkoutLock.current = false; }
  }

  const pendingPixId = liveRegistered?.channel === "pix" && liveRegistered.paymentStatus === "PENDENTE" ? liveRegistered.id : "";
  useEffect(() => {
    if (!pendingPixId) return;
    const abort = new AbortController();
    const timer = window.setInterval(async () => {
      try {
        const r = await fetch("/api/orders?mine=1", { cache: "no-store", signal: abort.signal });
        const d = await r.json();
        const o = r.ok && Array.isArray(d.orders) ? d.orders.find((v: { id: string }) => v.id === pendingPixId) : null;
        if (o && (o.paymentStatus !== "PENDENTE" || o.paymentReview) && !abort.signal.aborted)
          setLiveRegistered(old => old?.id === pendingPixId ? { ...old, paymentStatus: o.paymentStatus, review: o.paymentReview, pix: undefined } : old);
      } catch { /* Manual check remains available. */ }
    }, 5000);
    return () => { abort.abort(); window.clearInterval(timer); };
  }, [pendingPixId]);
  async function checkLivePix() {
    if (!liveRegistered || paymentChecking) return;
    setPaymentChecking(true);
    try {
      const r = await fetch("/api/payments/live/" + liveRegistered.id, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "resume" }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Não foi possível consultar o Pix.");
      setLiveRegistered(old => old ? { ...old, ...d, pix: d.pix } : null);
      setNotice(null);
    } catch (e) {
      setNotice({ text: e instanceof Error ? e.message : "Falha na consulta.", error: true });
      setLiveRegistered(old => old ? { ...old, pix: undefined } : null);
    } finally { setPaymentChecking(false); }
  }

  async function checkout() {
    if (!user || !items.length || !validQuote || !selectedOption || checkoutLock.current ||
        selectedOption.provider === "MELHOR_ENVIO_TESTE" || (mode === "delivery" && !selectedAddress)) return;
    checkoutLock.current = true;
    setBusy(true);
    setNotice(null);
    try {
      const response = await fetch("/api/orders", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode, addressId: mode === "delivery" ? addressId : null, quoteToken: selectedOption.token,
          items: items.map(line => ({ variantId: line.variantId, quantity: line.quantity })),
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        setNotice({ text: data.error || "Não foi possível registrar o pedido.", error: true });
        invalidateQuote();
        return;
      }
      clear();
      setCompleted(true);
      setNotice({ text: `Pedido #${data.order.number} registrado. ${data.notice || "Aguarde a confirmação."}` });
    } catch {
      setNotice({ text: "Não foi possível confirmar se o pedido foi registrado. Confira seus pedidos antes de tentar novamente.", error: true });
    } finally {
      setBusy(false);
      checkoutLock.current = false;
    }
  }

  return (
    <section className={`section page-container ${styles.page}`}>
      <nav className={styles.breadcrumb} aria-label="Localização atual">
        <Link href="/">Início</Link><span aria-hidden="true">›</span><span aria-current="page">Sacola</span>
      </nav>
      <span className="eyebrow">SUA SELEÇÃO</span>
      <h1 className="page-title">Sacola de compras</h1>
      {notice && <div ref={noticeRef} className={notice.error ? styles.error : styles.success} role={notice.error ? "alert" : "status"}>
        <div>{notice.text}</div>
        {user && /(?:meus |seus )?pedidos?/i.test(notice.text) && <div className={styles.noticeActions}>
          <Link className="button button-outline button-small" href="/conta#pedidos">Acessar meus pedidos</Link>
        </div>}
      </div>}
      {liveRegistered && <div className="panel-card" style={{ marginBottom: 20 }}>
        <h2>Pedido #{liveRegistered.number}</h2>
        {liveRegistered.channel === "pix" ? <>
          <p role="status">{liveRegistered.review ? "Pagamento em conferência. Não pague novamente." : liveRegistered.paymentStatus === "APROVADO" ? "Pagamento confirmado!" :
            liveRegistered.paymentStatus === "PENDENTE" ? liveRegistered.notice || "Aguardando pagamento via Pix." : "Pagamento encerrado. Confira Meus pedidos."}</p>
          {liveRegistered.paymentStatus === "PENDENTE" && !liveRegistered.review && liveRegistered.pix &&
            <PixPaymentPanel pix={liveRegistered.pix} totalCents={liveRegistered.totalCents}/>}
          {liveRegistered.paymentStatus === "PENDENTE" && <button type="button" className="button button-outline" disabled={paymentChecking} onClick={checkLivePix}>{paymentChecking ? "Consultando..." : "Consultar pagamento / Pix"}</button>}
        </> : <p>{liveRegistered.notice || "Conclua o pagamento no ambiente seguro do Mercado Pago. A confirmação é automática."}</p>}
        {liveRegistered.checkoutUrl && <a className="button" href={liveRegistered.checkoutUrl}>Pagar com Mercado Pago</a>}
        <Link className="button button-outline" href="/conta#pedidos">Meus pedidos</Link>
      </div>}
      {!ready ? <p role="status">Carregando sua sacola...</p> : !items.length ?
        <div className="empty-state">
          <p>{completed ? "Você pode continuar explorando nossas peças." : "Sua sacola está vazia."}</p>
          <Link className="button" href="/produtos">Explorar peças</Link>
          {(completed || user) && <Link className={`button button-outline ${styles.ordersLink}`} href="/conta#pedidos">Meus pedidos</Link>}
        </div> :
        <div className={`cart-layout ${styles.cartLayout}`}>
          <div className="cart-list">
            {items.map(item => (
              <article className="cart-row" key={item.variantId}>
                <div className="cart-thumb">
                  {item.image ?
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={item.image} alt={item.name}/> : "AMORA"}
                </div>
                <div className="cart-item-info">
                  <strong>{item.slug ? <Link href={`/produto/${item.slug}`}>{item.name}</Link> : item.name}</strong>
                  <small>Tamanho: {item.size} · Cor: {item.color}</small>
                  <strong>{money(item.priceCents)} por unidade</strong>
                  <div className="quantity-controls">
                    <button type="button" disabled={locked || item.quantity <= 1} aria-label={`Diminuir quantidade de ${item.name}`} onClick={() => { invalidateQuote(); change(item.variantId, item.quantity - 1); }}>−</button>
                    <span aria-label="Quantidade">{item.quantity}</span>
                    <button type="button" disabled={locked || item.quantity >= item.stock} aria-label={`Aumentar quantidade de ${item.name}`} onClick={() => { invalidateQuote(); change(item.variantId, item.quantity + 1); }}>+</button>
                    <button type="button" className="remove-button" disabled={locked} onClick={() => { invalidateQuote(); remove(item.variantId); }}>Remover</button>
                  </div>
                  {item.quantity >= item.stock && <small>Limite disponível atingido.</small>}
                </div>
              </article>
            ))}
          </div>

          <aside className={`summary-card ${styles.summary}`}>
            <h2>Resumo do pedido</h2>
            <div className="summary-line"><span>Subtotal</span><strong>{money(subtotal)}</strong></div>
            {validQuote && subtotal !== total && <p className={styles.hint}>Os preços das peças foram atualizados conforme o cadastro atual da loja. Confira o novo subtotal.</p>}
            <div className="summary-line"><span>Frete</span><strong>{selectedOption ? selectedOption.priceCents === 0 ? "Grátis" : money(selectedOption.priceCents) : "A calcular"}</strong></div>
            <div className="summary-line total-line"><span>{selectedOption ? "Total" : "Total parcial"}</span><strong>{money(subtotal + (selectedOption?.priceCents ?? 0))}</strong></div>
            <div className={styles.delivery}>
              <fieldset className={styles.shippingFieldset} disabled={locked || accountLoading || !!loadError || !user}>
                <legend>Como deseja receber?</legend>
                <label className={styles.choice} data-selected={mode === "delivery"}>
                  <input type="radio" name="delivery-mode" checked={mode === "delivery"} onChange={() => { setMode("delivery"); invalidateQuote(); }}/>
                  <span><strong>Receber no endereço</strong><small>Entrega local ou transportadora, conforme o CEP.</small></span>
                </label>
                <label className={styles.choice} data-selected={mode === "pickup"}>
                  <input type="radio" name="delivery-mode" checked={mode === "pickup"} onChange={() => { setMode("pickup"); invalidateQuote(); }}/>
                  <span><strong>Retirar na loja</strong><small>Sem cobrança de frete.</small></span>
                </label>
              </fieldset>
              {mode === "pickup" && <div className={styles.addressPreview}>
                <strong>Amora Concept</strong>
                <span>{storeShipping.pickupAddress}</span>
                <span>Retirada após confirmação da loja.</span>
                <a className={styles.mapLink} href={storeShipping.pickupMap} target="_blank" rel="noreferrer">Ver localização no mapa</a>
              </div>}
              {mode === "delivery" && <strong>Endereço de entrega</strong>}
              {accountLoading ? <p role="status">Carregando endereços...</p> : loadError ?
                <div role="alert" className={styles.error}>
                  <p>{loadError}</p>
                  <button type="button" className="button button-outline button-small" onClick={() => setRetry(n => n + 1)}>Tentar novamente</button>
                </div> : user ? mode === "delivery" ? <>
                  {addresses.length ? <>
                    <label htmlFor="delivery-address">Selecione um endereço</label>
                    <select id="delivery-address" value={addressId} disabled={locked} onChange={e => { setAddressId(e.target.value); invalidateQuote(); }}>
                      <option value="">Selecione um endereço</option>
                      {addresses.map(a => <option key={a.id} value={a.id}>{a.label}{a.isPrimary ? " (principal)" : ""} — {a.city}/{a.state}</option>)}
                    </select>
                    {selectedAddress && <div className={styles.addressPreview}>
                      <strong>{selectedAddress.recipient}</strong>
                      <span>{selectedAddress.street}, {selectedAddress.number}{selectedAddress.complement ? ` · ${selectedAddress.complement}` : ""}</span>
                      <span>{selectedAddress.neighborhood} — {selectedAddress.city}/{selectedAddress.state}</span>
                      <span>CEP {formatAddressZip(selectedAddress.zipCode)}</span>
                    </div>}
                  </> : <p className={styles.hint}>Você ainda não tem um endereço cadastrado.</p>}
                  <AddressBook addresses={addresses} user={user} selectedId={addressId} compact disabled={busy || quoteLoading || paymentChecking} onChange={addressChanged} onBusy={setAddressBusy}/>
                </> : null : <p className={styles.hint}>Entre na sua conta ou cadastre-se para continuar.</p>}
              {user && !accountLoading && !loadError && <>
                <button type="button" className="button button-outline full-button" disabled={locked || (mode === "delivery" && !selectedAddress)} onClick={calculateShipping}>
                  {quoteLoading ? "Calculando..." : validQuote ? "Recalcular frete" : mode === "pickup" ? "Confirmar retirada" : "Calcular frete"}
                </button>
                {quoteLoading && <p role="status" className={styles.hint}>Consultando opções de entrega...</p>}
                {quoteError && <p className={styles.error} role="alert">{quoteError}</p>}
                {validQuote && <fieldset className={styles.shippingFieldset} disabled={locked}>
                  <legend>Opções disponíveis</legend>
                  {validQuote.options.map(option => <label className={styles.choice} key={option.serviceId} data-selected={option.token === selectedToken}>
                    <input type="radio" name="shipping-option" checked={option.token === selectedToken} onChange={() => { setSelectedToken(option.token); setPayment(null); attempt.current = null; }}/>
                    <span><strong>{option.serviceName}</strong>
                      <small>{option.provider === "MELHOR_ENVIO_TESTE" ? "Cotação de teste · " : ""}{option.priceCents === 0 ? "Grátis" : money(option.priceCents)} · {option.maxDays > 0 ? `${option.minDays === option.maxDays ? option.maxDays : option.minDays + " a " + option.maxDays} dia(s) útil(eis) após postagem/preparo` : "Disponibilidade após confirmação da loja"}</small>
                    </span>
                  </label>)}
                  <p className={styles.hint}>Cotação válida por 15 minutos. Alterar o endereço ou a sacola exige nova cotação.</p>
                </fieldset>}
                {selectedOption?.provider === "MELHOR_ENVIO_TESTE" && <p className={styles.hint}>Cotação de teste. Somente um pagamento de teste poderá ser iniciado.</p>}
              </>}
            </div>
            {!accountLoading && !loadError && !user ? <Link className="button full-button" href="/login?next=/carrinho">Entrar para continuar</Link> :
              <>
                {liveEnabled || pixEnabled ? <div className={styles.payment}>
                  <strong>Pagamento com Mercado Pago</strong>
                  <p className={styles.hint}>{pixEnabled ? "Pague via Pix dentro da loja ou escolha outra opção disponível." : "Escolha o meio de pagamento no checkout seguro do Mercado Pago."}</p>
                  {pixEnabled && <button type="button" className="button full-button" disabled={locked || accountLoading || !!loadError || !user || !selectedOption || selectedOption.provider === "MELHOR_ENVIO_TESTE"} onClick={() => startLivePayment("pix")}>{busy ? "Preparando pedido..." : "Pagar com Pix"}</button>}
                  {liveEnabled &&
                  <button type="button" className="button full-button" disabled={locked || accountLoading || !!loadError || !user || !selectedOption || selectedOption.provider === "MELHOR_ENVIO_TESTE"} onClick={() => startLivePayment("pro")}>
                    {busy ? "Reservando pedido..." : pixEnabled ? "Cartão e outras opções" : "Finalizar e pagar"}
                  </button>}
                  <p className={styles.hint}>Já iniciou uma compra? Consulte seus pedidos para pagar, conferir ou cancelar.</p>
                  {user && <Link className="button button-outline full-button" href="/conta#pedidos">Meus pedidos</Link>}
                </div> : paymentEnabled ? <div className={styles.payment}>
                  <strong>Pagamento com Mercado Pago</strong>
                  <p className={styles.hint}>Ambiente de teste · As opções de pagamento dependem das credenciais de teste. Pix pode não estar disponível. Não use cartão real nem efetue pagamento real.</p>
                  {!payment && <button type="button" className="button full-button" disabled={locked || accountLoading || !!loadError || !user || !selectedOption} onClick={startPayment}>
                    {busy ? "Preparando checkout..." : "Preparar pagamento de teste"}
                  </button>}
                  {payment && <div className={styles.paymentResult} role="status">
                    <strong>Teste #{payment.number}</strong>
                    <p>{paymentTestLabel(payment.paymentStatus)}</p>
                    {payment.paymentStatus === "TESTE_PENDENTE" && <a className="button full-button" href={payment.checkoutUrl} target="_blank" rel="noreferrer">Abrir pagamento de teste</a>}
                    <button type="button" className="button button-outline full-button" disabled={locked} onClick={checkPayment}>{paymentChecking ? "Consultando..." : "Consultar resultado do teste"}</button>
                    <p className={styles.hint}>Abra o checkout de teste em outra aba e volte aqui para consultar o resultado. O teste não reserva estoque, não gera uma venda e não despacha produtos.</p>
                    <Link href="/conta" className={styles.mapLink}>Meus pedidos e testes</Link>
                  </div>}
                </div> : legacyBlocked ? <p className="muted-note">As compras online estão temporariamente indisponíveis. Nenhuma cobrança será gerada.</p> : <>
                  <button type="button" className="button full-button" disabled={locked || accountLoading || !!loadError || !user || !selectedOption || selectedOption.provider === "MELHOR_ENVIO_TESTE"} onClick={checkout}>
                    {busy ? "Registrando..." : "Registrar pedido sem pagamento"}
                  </button>
                  <p className="muted-note">O pagamento online ainda não foi configurado. Não use para vendas reais.</p>
                </>}
                {!accountLoading && user && !selectedOption && !loadError && <p className={styles.hint}>Calcule e selecione uma opção de entrega ou retirada para continuar.</p>}
              </>}
            <Link href="/produtos" className={`button button-outline full-button ${styles.continue}`}>Continuar comprando</Link>
          </aside>
        </div>}
    </section>
  );
}
