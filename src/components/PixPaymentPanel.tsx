"use client";
import { useEffect, useState } from "react";
import { money } from "@/lib/money";
import type { PixDetails } from "@/lib/mp-live-core";

export default function PixPaymentPanel({ pix, totalCents }: { pix: PixDetails; totalCents: number }) {
  const [copied, setCopied] = useState(false);
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    setCopied(false);
    const end = pix.expiresAt ? Date.parse(pix.expiresAt) : NaN;
    const update = () => setExpired(Number.isFinite(end) && end <= Date.now());
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [pix]);
  if (expired) return <p role="status">O horário de validade informado pelo Mercado Pago passou. Consulte o pagamento antes de tentar novamente.</p>;
  return <div style={{ padding: 20, margin: "16px 0", border: "1px solid #e3d3d9", borderRadius: 12, maxWidth: 520, background: "#fff", color: "#512a40" }}>
    <h3>Pagamento via Pix</h3>
    <p><strong>Total: {money(totalCents)}</strong></p>
    <p>Abra o aplicativo do seu banco e escaneie o QR Code ou copie o código abaixo.</p>
    {pix.imageBase64 && (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={"data:image/png;base64," + pix.imageBase64} alt="QR Code Pix do pedido" style={{ width: 220, maxWidth: "100%", height: "auto", display: "block", margin: "16px auto" }}/>
    )}
    <label style={{ display: "block" }}>Pix copia e cola
      <textarea readOnly value={pix.code} rows={3} onFocus={e => e.target.select()} style={{ display: "block", width: "100%", font: "inherit", margin: "8px 0", resize: "vertical" }}/>
    </label>
    <button type="button" className="button full-button" onClick={async () => {
      try { await navigator.clipboard.writeText(pix.code); setCopied(true); }
      catch { setCopied(false); }
    }}>{copied ? "Código copiado!" : "Copiar código Pix"}</button>
    {pix.expiresAt && <p>Válido até {new Date(pix.expiresAt).toLocaleString("pt-BR")}.</p>}
    {pix.ticketUrl && <p><a href={pix.ticketUrl} target="_blank" rel="noreferrer">Ver instruções no Mercado Pago</a></p>}
    <p role="status">Se já pagou, não pague novamente. A confirmação é automática pelo Mercado Pago.</p>
  </div>;
}
