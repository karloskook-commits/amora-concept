"use client";
import { useSession } from "@/components/SessionProvider";

import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { money } from "@/lib/money";
import styles from "./products.module.css";

type Brand = { id: string; name: string; prefix: string; nextNumber: number };
type Product = {
  id: string; name: string; description: string; sku: string; priceCents: number;
  promoCents: number | null; saleCents: number; gender: string; fabric: string; care: string;
  weightGrams: number; heightCm: number; widthCm: number; lengthCm: number;
  brand: Pick<Brand, "id" | "name" | "prefix"> | null;
  featured: boolean; category: { name: string }; images: { url: string; alt: string }[];
  variants: { id: string; sku: string; size: string; color: string; stock: number; colorHex: string }[];
};
type VariantForm = { size: string; color: string; stock: string; colorHex: string };
const blankVariant = (): VariantForm => ({ size: "P", color: "Vinho", stock: "0", colorHex: "#5A2A45" });
const blankForm = () => ({ name: "", description: "", category: "Scrubs", gender: "feminino", price: "", promoPrice: "", sku: "", brandId: "", fabric: "", care: "", featured: false, weightGrams: "", heightCm: "", widthCm: "", lengthCm: "" });
const centsInput = (value: number) => (value / 100).toFixed(2).replace(".", ",");
const categories = ["Scrubs", "Moda fitness", "Acessórios"];

export default function AdminProducts() {
  const { request } = useSession();
  const [products, setProducts] = useState<Product[]>([]);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [newBrand, setNewBrand] = useState("");
  const [addingBrand, setAddingBrand] = useState(false);
  const [search, setSearch] = useState("");
  const [brandFilter, setBrandFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [expectedStock, setExpectedStock] = useState<{id:string; stock:number}[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [images, setImages] = useState<string[]>([]);
  const [form, setForm] = useState(blankForm);
  const [variants, setVariants] = useState<VariantForm[]>([blankVariant()]);
  const [pendingDelete, setPendingDelete] = useState<Product | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const noticeRef = useRef<HTMLParagraphElement>(null);

  async function load() {
    setLoading(true);
    try {
      const [r, b] = await Promise.all([request("/api/products", { cache: "no-store" }), request("/api/brands", { cache: "no-store" })]);
      const [d, bd] = await Promise.all([r.json(), b.json()]);
      if (!r.ok || !b.ok) throw new Error(d.error || bd.error || "Não foi possível carregar os produtos e marcas.");
      setProducts(d.products || []);
      setBrands(bd.brands || []);
    } catch (error) {
      setNotice({ text: error instanceof Error ? error.message : "Não foi possível carregar os produtos.", error: true });
    } finally { setLoading(false); }
  }

  useEffect(() => { void load(); }, []);

  useEffect(() => {
    if (pendingDelete && dialog.current && !dialog.current.open) dialog.current.showModal();
    if (!pendingDelete && dialog.current?.open) dialog.current.close();
  }, [pendingDelete]);

  useEffect(() => {
    if (notice) noticeRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [notice]);

  function resetForm(brandId = "") {
    setEditingId(null);
    setExpectedStock([]);
    setForm({ ...blankForm(), brandId });
    setNewBrand("");
    setImages([]);
    setVariants([blankVariant()]);
  }

  function edit(product: Product) {
    setNotice(null);
    setEditingId(product.id);
    setExpectedStock(product.variants.map(v=>({id:v.id,stock:v.stock})));
    setForm({
      name: product.name, description: product.description, category: product.category.name,
      gender: product.gender, price: centsInput(product.priceCents),
      promoPrice: product.promoCents === null ? "" : centsInput(product.promoCents),
      sku: product.sku, brandId: product.brand?.id || "", fabric: product.fabric, care: product.care, featured: product.featured,
      weightGrams: String(product.weightGrams), heightCm: String(product.heightCm),
      widthCm: String(product.widthCm), lengthCm: String(product.lengthCm),
    });
    setImages(product.images.map(image => image.url));
    setVariants(product.variants.map(v => ({ size: v.size, color: v.color, stock: String(v.stock), colorHex: v.colorHex })));
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function upload(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (!files.length || uploading || busy) return;
    if (files.length + images.length > 20) {
      setNotice({ text: "Você pode anexar até 20 imagens por produto.", error: true });
      return;
    }
    setUploading(true);
    setNotice(null);
    try {
      for (const file of files) {
        if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024) {
          throw new Error("Use fotos JPG, PNG ou WebP de até 5 MB.");
        }
        const fd = new FormData();
        fd.append("file", file);
        const r = await request("/api/upload", { method: "POST", body: fd });
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || "Não foi possível enviar a imagem.");
        setImages(old => [...old, d.url]);
      }
      setNotice({ text: "Fotos anexadas. Salve o produto para concluir." });
    } catch (error) {
      setNotice({ text: error instanceof Error ? error.message : "Falha ao enviar a foto.", error: true });
    } finally { setUploading(false); }
  }

  function updateVariant(index: number, field: keyof VariantForm, value: string) {
    setVariants(old => old.map((v, i) => i === index ? { ...v, [field]: value } : v));
  }

  async function addBrand() {
    if (addingBrand || busy || uploading || !newBrand.trim()) return;
    setAddingBrand(true);
    setNotice(null);
    try {
      const r = await request("/api/brands", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newBrand }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Não foi possível cadastrar a marca.");
      setBrands(old => [...old.filter(b => b.id !== d.brand.id), d.brand].sort((a,b) => a.name.localeCompare(b.name, "pt-BR")));
      setForm(old => ({ ...old, brandId: d.brand.id }));
      setNewBrand("");
      setNotice({ text: `Marca ${d.brand.name} selecionada. Código fixo: ${d.brand.prefix}.` });
    } catch (error) { setNotice({ text: error instanceof Error ? error.message : "Falha ao cadastrar a marca.", error: true }); }
    finally { setAddingBrand(false); }
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || uploading || addingBrand) return;
    setBusy(true);
    setNotice(null);
    const wasEditing = Boolean(editingId);
    try {
      const payload = { ...form, expectedStock, weightGrams: Number(form.weightGrams), heightCm: Number(form.heightCm),
        widthCm: Number(form.widthCm), lengthCm: Number(form.lengthCm), images, variants: variants.map(v => ({ ...v, stock: Number(v.stock) })) };
      const r = await request(editingId ? `/api/products/${editingId}` : "/api/products", {
        method: wasEditing ? "PATCH" : "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Não foi possível salvar o produto.");
      setProducts(old => wasEditing ? old.map(p => p.id === d.product.id ? d.product : p) : [d.product, ...old]);
      resetForm(d.product.brand?.id || "");
      setNotice({ text: (wasEditing ? "Alterações salvas. " : "Produto cadastrado. ") + "SKU: " + d.product.sku });
      // Refresh the next sequence after each successful registration.
      try {
        const b = await request("/api/brands", { cache: "no-store" });
        if (b.ok) setBrands((await b.json()).brands || []);
      } catch { /* The server always assigns the authoritative code. */ }
    } catch (error) {
      setNotice({ text: error instanceof Error ? error.message : "Erro de conexão. Tente novamente.", error: true });
    } finally { setBusy(false); }
  }

  function openDelete(product: Product) {
    setDeleteError("");
    setPendingDelete(product);
  }

  async function confirmDelete() {
    if (!pendingDelete || busy || uploading) return;
    const id = pendingDelete.id;
    setBusy(true);
    setDeleteError("");
    try {
      const r = await request(`/api/products/${id}`, { method: "DELETE" });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Não foi possível apagar o produto.");
      setProducts(old => old.filter(p => p.id !== id));
      if (editingId === id) resetForm();
      setPendingDelete(null);
      setNotice({ text: "Produto apagado com sucesso. O histórico dos pedidos foi preservado." });
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : "Erro de conexão. Tente novamente.");
    } finally { setBusy(false); }
  }

  const locked = busy || uploading || addingBrand;
  const selectedBrand = brands.find(b => b.id === form.brandId);
  const editingBrandLocked = !!products.find(p => p.id === editingId)?.brand;
  const canon = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  const filteredProducts = products.filter(p => (!brandFilter || (brandFilter === "none" ? !p.brand : p.brand?.id === brandFilter)) &&
    canon([p.name, p.sku, p.brand?.name || "", p.brand?.prefix || "", ...p.variants.map(v => v.sku)].join(" ")).includes(canon(search)));
  const categoryOptions = [...new Set([...categories, ...products.map(p => p.category.name), form.category])];

  return (
    <section className="section page-container">
      <span className="eyebrow">ADMINISTRAÇÃO</span>
      <h1 className="page-title">Produtos</h1>
      {notice && (
        <p ref={noticeRef} className={notice.error ? styles.error : styles.success} role={notice.error ? "alert" : "status"}>
          {notice.text}
        </p>
      )}
      <div className="admin-content-grid">
        <form ref={formRef} className={`panel-card stack-form ${styles.form}`} onSubmit={submit}>
          <h2>{editingId ? "Editar roupa" : "Cadastrar nova roupa"}</h2>
          {editingId && <p className={styles.editing}>Editando: {products.find(p => p.id === editingId)?.name || form.name}</p>}
          <fieldset disabled={locked} className="stack-form">
            <label>Nome do produto<input required value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))}/></label>
            <label>Marca<select required={!editingId} disabled={editingBrandLocked} value={form.brandId}
              onChange={e => setForm(f => ({ ...f, brandId: e.target.value, sku: editingId ? f.sku : "" }))}>
              <option value="">{editingId ? "Sem marca cadastrada" : "Selecione uma marca"}</option>
              {brands.map(b => <option key={b.id} value={b.id}>{b.name} · {b.prefix}</option>)}
            </select></label>
            {!editingBrandLocked && <div className="variant-editor">
              <label>Nova marca<input value={newBrand} maxLength={80} placeholder="Ex.: Amora" onChange={e => setNewBrand(e.target.value)}
                onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); void addBrand(); } }}/></label>
              <button type="button" className="button button-outline button-small" disabled={locked || newBrand.trim().length < 2} onClick={addBrand}>
                {addingBrand ? "Cadastrando..." : "Cadastrar / selecionar marca"}
              </button>
              <p className={styles.hint}>Se a marca já existir, o mesmo código será utilizado.</p>
            </div>}
            <label>Descrição<textarea value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))}/></label>
            <div className="form-two">
              <label>Categoria<select value={form.category} onChange={e => setForm(f => ({ ...f, category: e.target.value }))}>
                {categoryOptions.map(c => <option key={c}>{c}</option>)}
              </select></label>
              <label>Gênero<select value={form.gender} onChange={e => setForm(f => ({ ...f, gender: e.target.value }))}>
                <option value="feminino">Feminino</option><option value="masculino">Masculino</option><option value="unissex">Unissex</option>
              </select></label>
            </div>
            <div className="form-two">
              <label>Preço (ex.: 129,90)<input required inputMode="decimal" placeholder="129,90" value={form.price} onChange={e => setForm(f => ({ ...f, price: e.target.value }))}/></label>
              <label>Preço promocional<input inputMode="decimal" placeholder="Opcional" value={form.promoPrice} onChange={e => setForm(f => ({ ...f, promoPrice: e.target.value }))}/></label>
            </div>
            <div className="form-two">
              <label>SKU<input maxLength={100} placeholder={selectedBrand ? selectedBrand.prefix + "-" + String(selectedBrand.nextNumber).padStart(4,"0") : "Gerado ao salvar"} value={form.sku} onChange={e => setForm(f => ({ ...f, sku: e.target.value }))}/>
                <small className={styles.hint}>{editingId ? "O código atual é preservado se não for alterado." : "Deixe vazio para gerar o próximo código da marca."}</small></label>
              <label>Tecido/composição<input value={form.fabric} onChange={e => setForm(f => ({ ...f, fabric: e.target.value }))}/></label>
            </div>
            <label>Cuidados com a peça<input value={form.care} onChange={e => setForm(f => ({ ...f, care: e.target.value }))}/></label>
            <div className="variant-editor">
              <strong>Medidas para calcular o frete</strong>
              <p className={styles.hint}>Pese uma unidade pronta para envio, com sua embalagem. Arredonde as dimensões para cima em centímetros. Os valores antigos podem ser padrões do sistema; confira-os antes de ativar a transportadora.</p>
              <div className="form-two">
                <label>Peso (g)<input required type="number" min="1" max="30000" step="1" value={form.weightGrams} onChange={e => setForm(f => ({ ...f, weightGrams: e.target.value }))}/></label>
                <label>Altura (cm)<input required type="number" min="1" max="200" step="1" value={form.heightCm} onChange={e => setForm(f => ({ ...f, heightCm: e.target.value }))}/></label>
              </div>
              <div className="form-two">
                <label>Largura (cm)<input required type="number" min="1" max="200" step="1" value={form.widthCm} onChange={e => setForm(f => ({ ...f, widthCm: e.target.value }))}/></label>
                <label>Comprimento (cm)<input required type="number" min="1" max="200" step="1" value={form.lengthCm} onChange={e => setForm(f => ({ ...f, lengthCm: e.target.value }))}/></label>
              </div>
            </div>
            <div className="variant-editor">
              <div className="variant-editor-heading">
                <strong>Tamanhos, cores e estoque</strong>
                <button type="button" className="button button-outline button-small" onClick={() => setVariants(v => [...v, blankVariant()])}>+ Adicionar variação</button>
              </div>
              {variants.map((v, i) => (
                <div className="variant-form-row" key={i}>
                  <label>Tamanho<input value={v.size} onChange={e => updateVariant(i, "size", e.target.value)} required/></label>
                  <label>Cor<input value={v.color} onChange={e => updateVariant(i, "color", e.target.value)} required/></label>
                  <label>Estoque<input type="number" min="0" step="1" value={v.stock} onChange={e => updateVariant(i, "stock", e.target.value)} required/></label>
                  <button type="button" className="remove-button" disabled={variants.length === 1} onClick={() => setVariants(old => old.filter((_, index) => index !== i))}>Remover</button>
                </div>
              ))}
              {editingId && <p className={styles.hint}>Informe o estoque disponível, sem incluir peças já reservadas. Se uma compra mudar o estoque durante a edição, será necessário atualizar a página. Alterar tamanho ou cor substitui a combinação; variações com pedidos em andamento não podem ser removidas.</p>}
            </div>
            <label>Fotos do produto<input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={upload}/></label>
            {uploading && <p role="status">Enviando fotos...</p>}
            {!!images.length && <div className={styles.photos}>
              {images.map((url, index) => <div className={styles.photo} key={`${url}-${index}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={url} alt={`Foto ${index + 1} do produto`}/>
                <button type="button" className={styles.photoRemove} onClick={() => setImages(old => old.filter((_, i) => i !== index))}>Remover foto {index + 1}</button>
              </div>)}
            </div>}
            <label className="check-label"><input type="checkbox" checked={form.featured} onChange={e => setForm(f => ({ ...f, featured: e.target.checked }))}/> Destacar na loja</label>
            <button type="submit" className="button" disabled={locked}>{busy ? "Salvando..." : editingId ? "Salvar alterações" : "Cadastrar produto"}</button>
            {editingId && <button type="button" className="button button-outline" onClick={() => { resetForm(); setNotice({ text: "Edição cancelada. Nenhuma alteração foi salva." }); }}>Cancelar edição</button>}
          </fieldset>
        </form>

        <div className="panel-card">
          <h2>Produtos cadastrados</h2>
          <div className="stack-form">
            <label>Buscar por nome, marca ou SKU<input type="search" placeholder="Ex.: AMO-0001" value={search} onChange={e => setSearch(e.target.value)}/></label>
            <label>Filtrar marca<select value={brandFilter} onChange={e => setBrandFilter(e.target.value)}>
              <option value="">Todas as marcas</option><option value="none">Sem marca</option>
              {brands.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select></label>
            {!loading && <small role="status">{filteredProducts.length} de {products.length} produtos</small>}
          </div>
          {loading ? <p role="status">Carregando produtos...</p> : filteredProducts.length ? filteredProducts.map(p => (
            <div className="admin-product-row" key={p.id}>
              <div>
                <strong>{p.name}</strong>
                <small>{p.brand?.name || "Sem marca"} · SKU: {p.sku} · {money(p.saleCents)}</small>
                {p.variants.every(v => v.stock === 0) && <small>Esgotado — SKU preservado</small>}
                <small>{p.variants.map(v => `${v.size}/${v.color}: ${v.stock}`).join(" · ")}</small>
                {editingId === p.id && <small className={styles.editing}>Em edição</small>}
              </div>
              <div className={styles.actions}>
                <button type="button" className={styles.editButton} disabled={locked || editingId !== null} onClick={() => edit(p)}>Editar</button>
                <button type="button" className={styles.deleteButton} disabled={locked} onClick={() => openDelete(p)}>Apagar</button>
              </div>
            </div>
          )) : <p>{products.length ? "Nenhum produto corresponde à busca." : "Nenhum produto cadastrado ainda."}</p>}
        </div>
      </div>
      <dialog ref={dialog} className={styles.dialog} aria-labelledby="delete-title" aria-describedby="delete-description"
        onCancel={e => { e.preventDefault(); if (!busy) setPendingDelete(null); }}>
        <h2 id="delete-title">Apagar produto?</h2>
        <p id="delete-description">Você está prestes a apagar <strong>{pendingDelete?.name}</strong> da loja. Essa ação não poderá ser desfeita. Os pedidos concluídos continuam no histórico. O SKU ficará reservado e não será reutilizado. Para repor estoque depois, não apague a peça.</p>
        {deleteError && <p className={styles.error} role="alert">{deleteError}</p>}
        <div className={styles.dialogActions}>
          <button autoFocus type="button" className="button button-outline" disabled={busy} onClick={() => setPendingDelete(null)}>Cancelar</button>
          <button type="button" className={styles.danger} disabled={busy} onClick={confirmDelete}>{busy ? "Apagando..." : "Apagar produto"}</button>
        </div>
      </dialog>
    </section>
  );
}
