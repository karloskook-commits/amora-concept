"use client";
import Link from "next/link";
import { useSession } from "./SessionProvider";
import { useState } from "react";
import { money } from "@/lib/money";
type Product = { id: string; name: string; slug: string; saleCents: number; priceCents: number; images: { url: string }[]; variants: { id: string; size: string; color: string; stock: number }[]; category: { name: string } };
export default function ProductCard({ product }: { product: Product }) {
 const { request } = useSession();
 const [message, setMessage] = useState("");
 async function favorite() { const r = await request("/api/favorites", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ productId: product.id }) }); const d = await r.json(); setMessage(r.ok ? "Adicionado aos favoritos" : d.error || "Entre para favoritar"); }
 return <article className="product-card"><Link href={`/produto/${product.slug}`} className="product-image">{product.images[0]?.url ? <img src={product.images[0].url} alt={product.name}/> : <span>AMORA CONCEPT</span>}</Link><button className="favorite-heart" onClick={favorite} aria-label="Adicionar aos favoritos">♡</button><div className="product-info"><small>{product.category.name}</small><Link href={`/produto/${product.slug}`}><h3>{product.name}</h3></Link><strong>{money(product.saleCents)}</strong>{product.saleCents < product.priceCents && <del>{money(product.priceCents)}</del>}<Link className="button button-outline button-small" href={`/produto/${product.slug}`}>Escolher tamanho e cor</Link>{message && <small className="inline-message">{message}</small>}</div></article>;
}
