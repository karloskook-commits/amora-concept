"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { money } from "@/lib/money";
import { useCart } from "@/components/CartProvider";
import styles from "./store-navigation.module.css";

type P = {
  id: string; slug: string; name: string; description: string;
  priceCents: number; saleCents: number; fabric: string; care: string; sizeGuide: string;
  category: { name: string; slug: string };
  images: { url: string; alt: string }[];
  variants: { id: string; size: string; color: string; stock: number; colorHex: string }[];
};

export default function ProductDetail({ product }: { product: P }) {
  return <Details key={product.id} product={product}/>;
}

function Details({ product }: { product: P }) {
  const available = product.variants.filter(v => v.stock > 0);
  const [variantId, setVariantId] = useState(() => available.length === 1 ? available[0].id : "");
  const [quantity, setQuantity] = useState("1");
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const { add, items, ready } = useCart();
  const variant = product.variants.find(v => v.id === variantId);
  const alreadyInBag = items.find(i => i.variantId === variantId)?.quantity || 0;
  const remaining = Math.max(0, (variant?.stock || 0) - alreadyInBag);
  const amount = Number(quantity);

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!ready || !variant) return;
    if (!Number.isSafeInteger(amount) || amount < 1 || amount > remaining) {
      setMessage({ text: `Escolha uma quantidade entre 1 e ${remaining}.`, error: true });
      return;
    }
    const added = add({
      variantId: variant.id, productId: product.id, name: product.name, slug: product.slug,
      priceCents: product.saleCents, image: product.images[0]?.url || "",
      size: variant.size, color: variant.color, quantity: amount, stock: variant.stock,
    });
    if (!added) {
      setMessage({ text: "Não foi possível adicionar essa quantidade. Confira sua sacola.", error: true });
      return;
    }
    setMessage({ text: `${amount} ${amount === 1 ? "unidade adicionada" : "unidades adicionadas"} à sua sacola!` });
    setQuantity("1");
  }

  let hint = "Selecione o tamanho e a cor desejados.";
  if (!available.length) hint = "Esta peça está esgotada no momento.";
  else if (!ready) hint = "Carregando sua sacola...";
  else if (variant && remaining === 0) hint = "Você já está com todas as unidades disponíveis dessa variação na sacola.";
  else if (variant) hint = `Tamanho ${variant.size} · ${variant.color} selecionado. ${remaining} ${remaining === 1 ? "unidade adicional disponível" : "unidades adicionais disponíveis"}.`;

  return (
    <section className={`section page-container ${styles.detailSection}`}>
      <nav className={styles.breadcrumb} aria-label="Localização atual">
        <Link href="/">Início</Link><span aria-hidden="true">›</span>
        <Link href="/produtos">Peças</Link><span aria-hidden="true">›</span>
        <Link href={`/produtos?categoria=${encodeURIComponent(product.category.slug)}`}>{product.category.name}</Link>
        <span aria-hidden="true">›</span><span aria-current="page" className={styles.current}>{product.name}</span>
      </nav>
      <div className="detail-grid">
        <div className="detail-image">
          {product.images[0]?.url ?
            // eslint-disable-next-line @next/next/no-img-element
            <img src={product.images[0].url} alt={product.images[0].alt || product.name}/>
            : <span>AMORA CONCEPT</span>}
        </div>
        <div className="detail-info">
          <span className="eyebrow">{product.category.name}</span>
          <h1>{product.name}</h1>
          <strong className="detail-price">{money(product.saleCents)}</strong>{" "}
          {product.saleCents < product.priceCents && <del>{money(product.priceCents)}</del>}
          {product.description && <p>{product.description}</p>}
          <form onSubmit={submit} noValidate className={styles.buyForm}>
            <fieldset className={styles.choices}>
              <legend>Escolha tamanho e cor</legend>
              <div className="variant-list">
                {product.variants.map(v => (
                  <button type="button" key={v.id} disabled={v.stock < 1}
                    className={variantId === v.id ? "variant selected" : "variant"}
                    aria-pressed={variantId === v.id}
                    onClick={() => { setVariantId(v.id); setQuantity("1"); setMessage(null); }}>
                    {v.size} · {v.color} {v.stock < 1 ? "(esgotado)" : `(${v.stock} disponíveis)`}
                    {variantId === v.id && <span aria-hidden="true"> ✓</span>}
                  </button>
                ))}
              </div>
            </fieldset>
            <p id="selection-hint" className={styles.hint} role="status">{hint}</p>
            <label htmlFor="piece-quantity">Quantidade</label>
            <div className={styles.buyRow}>
              <input id="piece-quantity" className="quantity-input" type="number" min="1"
                max={Math.max(1, remaining)} step="1" value={quantity} disabled={!variant || remaining < 1 || !ready}
                onChange={e => { setQuantity(e.target.value); setMessage(null); }}/>
              <button type="submit" className="button" aria-describedby="selection-hint" disabled={!ready || !variant || remaining < 1}>
                Adicionar à sacola
              </button>
            </div>
            {message && <div className={message.error ? styles.error : styles.success} role={message.error ? "alert" : "status"}>
              <p>{message.text}</p>
              {!message.error && <Link href="/carrinho">Ver minha sacola →</Link>}
            </div>}
            {!message && alreadyInBag > 0 && <Link className="text-link" href="/carrinho">Ver minha sacola ({alreadyInBag} nesta variação) →</Link>}
          </form>
          <div className="product-extra">
            <h3>Detalhes da peça</h3><p>{product.fabric || "Composição não informada."}</p>
            <p>{product.care || "Consulte as instruções de lavagem na etiqueta."}</p>
            {product.sizeGuide && <p>Guia de medidas: {product.sizeGuide}</p>}
          </div>
        </div>
      </div>
    </section>
  );
}
