"use client";

import { Suspense, useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import ProductCard from "@/components/ProductCard";

type Product = {
  id: string; name: string; slug: string; saleCents: number; priceCents: number;
  images: { url: string }[]; variants: { id: string; size: string; color: string; stock: number }[];
  category: { name: string };
};
const categories = [
  { value: "todos", label: "Todas as categorias" },
  { value: "scrubs", label: "Scrubs" },
  { value: "fitness", label: "Moda fitness" },
  { value: "acessorios", label: "Acessórios" },
];

export default function ProductBrowser() {
  return <Suspense fallback={<p role="status">Carregando peças...</p>}><Browser/></Suspense>;
}

function Browser() {
  const pathname = usePathname();
  const router = useRouter();
  const params = useSearchParams();
  const catalog = pathname === "/produtos";
  const [products, setProducts] = useState<Product[]>([]);
  const [q, setQ] = useState("");
  const [gender, setGender] = useState("todos");
  const [homeCategory, setHomeCategory] = useState("todos");
  const category = catalog ? params.get("categoria") || "todos" : homeCategory;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  function chooseCategory(value: string) {
    if (!catalog) { setHomeCategory(value); return; }
    const next = new URLSearchParams(params.toString());
    if (value === "todos") next.delete("categoria");
    else next.set("categoria", value);
    router.replace(next.size ? `/produtos?${next}` : "/produtos", { scroll: false });
  }

  useEffect(() => {
    const controller = new AbortController();
    const filters = new URLSearchParams();
    if (q) filters.set("q", q);
    if (gender !== "todos") filters.set("genero", gender);
    if (category !== "todos") filters.set("categoria", category);
    setLoading(true);
    setError("");
    fetch(`/api/products?${filters}`, { signal: controller.signal, cache: "no-store" })
      .then(async r => {
        if (!r.ok) throw new Error("Não foi possível carregar as peças.");
        const data = await r.json();
        if (!controller.signal.aborted) setProducts(data.products || []);
      })
      .catch(() => { if (!controller.signal.aborted) setError("Não foi possível carregar as peças. Tente novamente."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [q, gender, category, retry]);

  return <>
    <div className="filters">
      <input aria-label="Buscar roupas" placeholder="O que você está procurando?" value={q} onChange={e => setQ(e.target.value)}/>
      <select aria-label="Categoria" value={category} onChange={e => chooseCategory(e.target.value)}>
        {!categories.some(c => c.value === category) && <option value={category}>{category}</option>}
        {categories.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
      </select>
      <select aria-label="Gênero" value={gender} onChange={e => setGender(e.target.value)}>
        <option value="todos">Todos os gêneros</option>
        <option value="feminino">Feminino</option>
        <option value="masculino">Masculino</option>
        <option value="unissex">Unissex</option>
      </select>
    </div>
    {loading ? <p role="status">Carregando peças...</p> :
      error ? <div role="alert"><p>{error}</p><button type="button" className="button button-outline button-small" onClick={() => setRetry(n => n + 1)}>Tentar novamente</button></div> :
      products.length ? <div className="products-grid">{products.map(p => <ProductCard key={p.id} product={p}/>)}</div> :
      <p role="status">Nenhuma peça encontrada. Experimente alterar os filtros.</p>}
  </>;
}
