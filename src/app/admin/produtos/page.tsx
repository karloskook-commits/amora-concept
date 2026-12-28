"use client";
import { useSession } from "@/components/SessionProvider";

import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { money } from "@/lib/money";
import styles from "./products.module.css";
import GoodsReceiptPanel from "./GoodsReceiptPanel";
import InitialReceiptFields, { initialHeader, type InitialXml } from "./InitialReceiptFields";
import { parseReceiptMoney } from "@/lib/receipt-math";
import { ConfirmProvider, useConfirm } from "@/components/ConfirmDialog";

type Brand = { id: string; name: string; prefix: string; nextNumber: number };
type Management = {
  purchaseCostCents: number; extraCostCents: number; commissionBps: number;
  supplierName: string; manufacturerRef: string; collection: string; minStock: number;
  ncm: string; cest: string; availablePhysical: boolean;
  subcategoryName: string; netWeightGrams: number | null; packagingType: string; fiscalInfo: string;
};
type VariantDetails = {
  priceOverrideCents: number | null; netWeightGrams: number | null; grossWeightGrams: number | null;
  packageHeightCm: number | null; packageWidthCm: number | null; packageLengthCm: number | null;
};
type Product = {
  active: boolean; management?: Management | null;
  id: string; name: string; description: string; sku: string; priceCents: number;
  promoCents: number | null; saleCents: number; gender: string; fabric: string; care: string;
  weightGrams: number; heightCm: number; widthCm: number; lengthCm: number;
  brand: Pick<Brand, "id" | "name" | "prefix"> | null;
  featured: boolean; category: { name: string }; images: { url: string; alt: string }[];
  variants: { id: string; sku: string; size: string; color: string; stock: number; colorHex: string; barcode: string | null; priceOverrideCents: number | null; netWeightGrams: number | null; grossWeightGrams: number | null; packageHeightCm: number | null; packageWidthCm: number | null; packageLengthCm: number | null }[];
};
const variantDetails = [
  ["priceOverrideCents", "Preço de venda próprio (R$)", 0],
  ["netWeightGrams", "Peso líquido (g)", 30000],
  ["grossWeightGrams", "Peso bruto (g)", 30000],
  ["packageHeightCm", "Altura (cm)", 200],
  ["packageWidthCm", "Largura (cm)", 200],
  ["packageLengthCm", "Comprimento (cm)", 200],
] as const;
type VariantForm = { size: string; color: string; stock: string; colorHex: string; barcode: string; xmlIndex?: number } & Record<keyof VariantDetails, string>;
const blankDetails = () => ({ priceOverrideCents: "", netWeightGrams: "", grossWeightGrams: "", packageHeightCm: "", packageWidthCm: "", packageLengthCm: "" });
const asOptionalNumber = (v: string) => v.trim() === "" ? null : Number(v);
const blankVariant = (): VariantForm => ({ ...blankDetails(), size: "P", color: "Vinho", stock: "0", colorHex: "#5A2A45", barcode: "" });
const blankManagement = () => ({
  purchaseCostCents: "", extraCostCents: "", commissionBps: "", supplierName: "",
  manufacturerRef: "", collection: "", subcategoryName: "", netWeightGrams: "", packagingType: "", fiscalInfo: "", minStock: "0", ncm: "", cest: "", availablePhysical: true,
});
const blankForm = () => ({ management: blankManagement(), publishOnline: false, name: "", description: "", category: "Scrubs", gender: "unissex", price: "", promoPrice: "", sku: "", brandId: "", fabric: "", care: "", featured: false, weightGrams: "", heightCm: "", widthCm: "", lengthCm: "" });
const centsInput = (value: number) => (value / 100).toFixed(2).replace(".", ",");
const categories = ["Scrubs", "Moda fitness", "Acessórios"];
function displayCents(value: string): number | null {
  if (!/^(?:\d+(?:[,.]\d{1,2})?|\d{1,3}(?:\.\d{3})+,\d{1,2})$/.test(value.trim())) return null;
  const n = Math.round(Number(value.includes(",") ? value.replace(/\./g, "").replace(",", ".") : value) * 100);
  return Number.isSafeInteger(n) && n >= 0 && n <= 2147483647 ? n : null;
}

export default function AdminProducts() {
  return <ConfirmProvider><AdminProductsContent /></ConfirmProvider>;
}

function AdminProductsContent() {
  const askConfirm = useConfirm();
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
  const [mode, setMode] = useState<"product" | "receipt">("product");
  const [fromReceipt, setFromReceipt] = useState(false);
  const [receiveNow, setReceiveNow] = useState(true);
  const [receiptHeader,setReceiptHeader] = useState(initialHeader);
  const [initialXml,setInitialXml] = useState<InitialXml|null>(null);
  const [documentBusy,setDocumentBusy] = useState(false);
  const integrated = !editingId && !fromReceipt && receiveNow;
  function clearInitialXml() {
    setInitialXml(null);
    setVariants(old=>old.map(v=>({...v,stock:"0",xmlIndex:undefined})));
  }
  function applyInitialXml(n:InitialXml) {
    setInitialXml(n);
    setVariants(old=>old.map(v=>({...v,stock:"0",xmlIndex:undefined})));
    const units=n.lines.reduce((a,l)=>a+l.qty,0);
    const unitCost=Math.round(n.lines.reduce((a,l)=>a+l.grossCents,0)/units);
    setForm(f=>({...f,management:{...f.management,purchaseCostCents:centsInput(unitCost),extraCostCents:""}}));
  }
  const [receiptSelection, setReceiptSelection] = useState<{productId:string;token:number;fromNew?:boolean}|null>(null);
  const receiptRef = useRef<HTMLDivElement>(null);
  function showReceipt(productId?: string, atItems = false, fromNew = false) {
    setMode("receipt");
    if (productId) setReceiptSelection({productId, token: Date.now(), fromNew});
    setTimeout(() => (atItems ? document.getElementById("produtos-recebidos") : receiptRef.current)?.scrollIntoView({behavior:"smooth",block:"start"}), 80);
  }
  async function returnToReceipt() {
    if (fromReceipt && !(await askConfirm("Voltar à entrada sem cadastrar esta roupa? Os itens e o documento da entrada serão preservados.", { confirmLabel: "Voltar à entrada" }))) return;
    if (fromReceipt) { resetForm(); setFromReceipt(false); setNotice(null); }
    showReceipt(undefined, true);
  }
  async function showNewProduct() {
    if ((form.name || editingId) && !(await askConfirm("Descartar o rascunho do cadastro atual?", { confirmLabel: "Descartar", danger: true }))) return;
    resetForm();
    setNotice(null);
    setFromReceipt(true);
    setMode("product");
    setTimeout(() => formRef.current?.scrollIntoView({behavior:"smooth",block:"start"}), 80);
  }
  const formRef = useRef<HTMLFormElement>(null);
  const noticeRef = useRef<HTMLParagraphElement>(null);

  async function load() {
    setLoading(true);
    try {
      const [r, b] = await Promise.all([request("/api/products?gestao=1", { cache: "no-store" }), request("/api/brands", { cache: "no-store" })]);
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
    setReceiptHeader(initialHeader());
    setInitialXml(null);
    setReceiveNow(true);
  }

  function edit(product: Product) {
    setNotice(null);
    setMode("product");
    setFromReceipt(false);
    setReceiptHeader(initialHeader());
    setInitialXml(null);
    setEditingId(product.id);
    setExpectedStock(product.variants.map(v=>({id:v.id,stock:v.stock})));
    const m = product.management;
    setForm({
      publishOnline: product.active,
      management: m ? {
        purchaseCostCents: centsInput(m.purchaseCostCents), extraCostCents: centsInput(m.extraCostCents),
        commissionBps: centsInput(m.commissionBps), supplierName: m.supplierName,
        manufacturerRef: m.manufacturerRef, collection: m.collection, minStock: String(m.minStock),
        ncm: m.ncm, cest: m.cest, availablePhysical: m.availablePhysical,
        subcategoryName: m.subcategoryName ?? "", netWeightGrams: m.netWeightGrams == null ? "" : String(m.netWeightGrams),
        packagingType: m.packagingType ?? "", fiscalInfo: m.fiscalInfo ?? "",
      } : blankManagement(),
      name: product.name, description: product.description, category: product.category.name,
      gender: product.gender, price: centsInput(product.priceCents),
      promoPrice: product.promoCents === null ? "" : centsInput(product.promoCents),
      sku: product.sku, brandId: product.brand?.id || "", fabric: product.fabric, care: product.care, featured: product.featured,
      weightGrams: String(product.weightGrams), heightCm: String(product.heightCm),
      widthCm: String(product.widthCm), lengthCm: String(product.lengthCm),
    });
    setImages(product.images.map(image => image.url));
    setVariants(product.variants.map(v => ({ size: v.size, color: v.color, stock: String(v.stock), colorHex: v.colorHex, barcode: v.barcode || "",
      priceOverrideCents: v.priceOverrideCents == null ? "" : centsInput(v.priceOverrideCents),
      netWeightGrams: v.netWeightGrams == null ? "" : String(v.netWeightGrams),
      grossWeightGrams: v.grossWeightGrams == null ? "" : String(v.grossWeightGrams),
      packageHeightCm: v.packageHeightCm == null ? "" : String(v.packageHeightCm),
      packageWidthCm: v.packageWidthCm == null ? "" : String(v.packageWidthCm),
      packageLengthCm: v.packageLengthCm == null ? "" : String(v.packageLengthCm),
    })));
    setTimeout(() => formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 80);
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
    if (busy || uploading || addingBrand || documentBusy) return;
    setBusy(true);
    setNotice(null);
    const wasEditing = Boolean(editingId);
    try {
      const moneyField=(v:string)=>parseReceiptMoney(v.trim()||"0");
      const initialReceipt=integrated?{...receiptHeader,supplierDocument:receiptHeader.supplierDocument.replace(/\D/g,""),
        discountCents:moneyField(receiptHeader.discount),freightCents:moneyField(receiptHeader.freight),packagingCents:moneyField(receiptHeader.packaging),otherCents:moneyField(receiptHeader.other),
        installments:Number(receiptHeader.installments),xmlLinks:variants.flatMap((v,i)=>v.xmlIndex===undefined?[]:[{variantIndex:i,xmlIndex:v.xmlIndex}])}:null;
      const payload = { ...form, initialReceipt, management: { ...form.management,...(integrated?{supplierName:receiptHeader.supplierName,extraCostCents:""}:{}), minStock: Number(form.management.minStock), netWeightGrams: asOptionalNumber(form.management.netWeightGrams) }, expectedStock, weightGrams: Number(form.weightGrams), heightCm: Number(form.heightCm),
        widthCm: Number(form.widthCm), lengthCm: Number(form.lengthCm), images, variants: variants.map(v => ({ ...v, stock: wasEditing || integrated ? Number(v.stock) : 0,
          netWeightGrams: asOptionalNumber(v.netWeightGrams), grossWeightGrams: asOptionalNumber(v.grossWeightGrams),
          packageHeightCm: asOptionalNumber(v.packageHeightCm), packageWidthCm: asOptionalNumber(v.packageWidthCm),
          packageLengthCm: asOptionalNumber(v.packageLengthCm) })) };
      const r = await request(editingId ? `/api/products/${editingId}` : "/api/products", {
        method: wasEditing ? "PATCH" : "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Não foi possível salvar o produto.");
      setProducts(old => wasEditing ? old.map(p => p.id === d.product.id ? d.product : p) : [d.product, ...old]);
      resetForm(d.product.brand?.id || "");
      if (fromReceipt && !wasEditing) { setFromReceipt(false); showReceipt(d.product.id, true, true); }
      else setNotice({ text: (wasEditing ? "Alterações salvas. " : d.initialReceipt ? "Produto cadastrado e entrada confirmada! " : "Produto cadastrado. ") + "SKU: " + d.product.sku });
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

  const locked = busy || uploading || addingBrand || documentBusy;
  const selectedBrand = brands.find(b => b.id === form.brandId);
  const editingBrandLocked = !!products.find(p => p.id === editingId)?.brand;
  const canon = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  const filteredProducts = products.filter(p => (!brandFilter || (brandFilter === "none" ? !p.brand : p.brand?.id === brandFilter)) &&
    canon([p.name, p.sku, p.brand?.name || "", p.brand?.prefix || "", ...p.variants.flatMap(v => [v.sku, v.barcode || ""])].join(" ")).includes(canon(search)));
  const categoryOptions = [...new Set([...categories, ...products.map(p => p.category.name), form.category])];

  const acquisition = displayCents(form.management.purchaseCostCents);
  const extras = form.management.extraCostCents.trim() ? displayCents(form.management.extraCostCents) : 0;
  const receivedUnits=variants.reduce((sum,v)=>sum+Number(v.stock||0),0);
  let totalCost = acquisition === null || extras === null ? null : acquisition + extras;
  let initialTotal:number|null=null;
  if(integrated && receivedUnits>0){
    try{
      const sum=initialXml?initialXml.lines.reduce((a,l)=>a+l.grossCents,0):receivedUnits*(acquisition??0);
      initialTotal=sum-parseReceiptMoney(receiptHeader.discount||"0")+parseReceiptMoney(receiptHeader.freight||"0")+parseReceiptMoney(receiptHeader.packaging||"0")+parseReceiptMoney(receiptHeader.other||"0");
      if(acquisition===null||!Number.isSafeInteger(initialTotal)||initialTotal<0||(initialXml&&variants.filter(v=>v.xmlIndex!==undefined).length!==initialXml.lines.length))initialTotal=null;
      totalCost=initialTotal===null?null:Math.round(initialTotal/receivedUnits);
    }catch{totalCost=null;initialTotal=null;}
  }
  const effectivePrice = displayCents(form.promoPrice.trim() ? form.promoPrice : form.price);
  const grossMargin = totalCost !== null && effectivePrice !== null && effectivePrice > 0
    ? ((effectivePrice - totalCost) / effectivePrice * 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 }) + "%" : "—";

  return (
    <section className="section page-container">
      <span className="eyebrow">AMORA GESTÃO</span>
      <h1 className="page-title">Produtos</h1>
      {notice && (
        <p ref={noticeRef} className={notice.error ? styles.error : styles.success} role={notice.error ? "alert" : "status"}>
          {notice.text}
        </p>
      )}
      <div className={styles.productWorkspace}>
        <nav className={styles.modeBar} aria-label="Operações de produtos">
          <button type="button" className={`${styles.modeOption} ${mode === "product" ? styles.modeOptionActive : ""}`} aria-pressed={mode === "product"} disabled={locked} onClick={() => setMode("product")}>
            <strong>Cadastrar produto novo</strong><span>Para roupas que ainda não existem no sistema.</span>
          </button>
          <button type="button" className={`${styles.modeOption} ${mode === "receipt" ? styles.modeOptionActive : ""}`} aria-pressed={mode === "receipt"} disabled={locked} onClick={() => fromReceipt ? returnToReceipt() : setMode("receipt")}>
            <strong>Receber mercadorias</strong><span>Para registrar novas compras, notas fiscais e reposições de estoque.</span>
          </button>
          <a className={styles.catalogJump} href="#produtos-cadastrados">Ver produtos cadastrados ↓</a>
        </nav>
        <form ref={formRef} className={`panel-card stack-form ${styles.form}`} onSubmit={submit} style={{display:mode === "product" ? undefined : "none"}}>
          <h2>{editingId ? "Editar roupa" : "Cadastrar produto novo"}</h2>
          {fromReceipt && <div className={styles.resumeCard}><p><strong>Entrada em andamento</strong></p><p>O documento e os itens já preenchidos serão preservados. Esta roupa será cadastrada sem estoque e você voltará à entrada para informar a quantidade recebida.</p><button type="button" className="button button-outline button-small" disabled={locked} onClick={returnToReceipt}>Voltar à entrada sem cadastrar</button></div>}
          {editingId && <p className={styles.editing}>Editando: {products.find(p => p.id === editingId)?.name || form.name}</p>}
          <fieldset disabled={locked} className="stack-form">
            {!editingId&&!fromReceipt&&<div className={styles.formSection}>
              <label className="check-label"><input type="checkbox" checked={receiveNow} onChange={async e=>{
                const checked=e.target.checked;
                if(!checked&&(initialXml||variants.some(v=>Number(v.stock)>0))&&!(await askConfirm("Descartar as quantidades e o documento desta entrada?", { confirmLabel: "Descartar", danger: true })))return;
                setReceiveNow(checked);
                if(!checked){clearInitialXml();setReceiptHeader(initialHeader());}
              }}/> Registrar a primeira entrada junto com o cadastro</label>
              <p className={styles.hint}>{receiveNow?"A roupa, o documento e o estoque serão salvos juntos.":"A roupa será cadastrada sem estoque; use Receber mercadorias quando receber mercadoria."}</p>
            </div>}
            {integrated&&<InitialReceiptFields header={receiptHeader} setHeader={setReceiptHeader} xmlData={initialXml} onXml={applyInitialXml} onClearXml={clearInitialXml} onBusy={setDocumentBusy}/>}
            <div className={styles.formSection}>
              <h3>Identificação</h3>
              <label>Nome do produto<input required value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))}/></label>
              <label>Descrição completa<textarea value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))}/></label>
            <label>Marca<select required={!editingId} disabled={editingBrandLocked} value={form.brandId}
              onChange={e => setForm(f => ({ ...f, brandId: e.target.value, sku: editingId ? f.sku : "" }))}>
              <option value="">{editingId ? "Sem marca cadastrada" : "Selecione uma marca"}</option>
              {brands.map(b => <option key={b.id} value={b.id}>{b.name} · {b.prefix}</option>)}
            </select></label>
            {!editingBrandLocked && <details className={styles.optionalDetails}><summary>+ Cadastrar nova marca</summary><div className="stack-form">
              <label>Nova marca<input value={newBrand} maxLength={80} placeholder="Ex.: Amora" onChange={e => setNewBrand(e.target.value)}
                onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); void addBrand(); } }}/></label>
              <button type="button" className="button button-outline button-small" disabled={locked || newBrand.trim().length < 2} onClick={addBrand}>
                {addingBrand ? "Cadastrando..." : "Cadastrar / selecionar marca"}
              </button>
              <p className={styles.hint}>Se a marca já existir, o mesmo código será utilizado.</p>
            </div></details>}

              <div className="form-two">
              <label>Código interno (SKU)<input maxLength={100} placeholder={selectedBrand ? selectedBrand.prefix + "-" + String(selectedBrand.nextNumber).padStart(4,"0") : "Gerado ao salvar"} value={form.sku} onChange={e => setForm(f => ({ ...f, sku: e.target.value }))}/>
                <small className={styles.hint}>{editingId ? "O código atual é preservado se não for alterado." : "Deixe vazio para gerar o próximo código da marca."}</small></label>

                <label>Referência do fabricante<input maxLength={100} value={form.management.manufacturerRef} onChange={e => setForm(f => ({ ...f, management: { ...f.management, manufacturerRef: e.target.value } }))}/></label>
              </div>
              <div className="form-two">
              <label>Categoria<input required list="catalog-categories" value={form.category} onChange={e => setForm(f => ({ ...f, category: e.target.value }))}/>
                <datalist id="catalog-categories">{categoryOptions.filter(Boolean).map(c => <option key={c} value={c}/>)}</datalist></label>

                <label>Subcategoria<input maxLength={100} value={form.management.subcategoryName} onChange={e => setForm(f => ({ ...f, management: { ...f.management, subcategoryName: e.target.value } }))}/></label>
              </div>
              <div className="form-two">
                {!integrated&&<label>Fornecedor<input maxLength={200} value={form.management.supplierName} onChange={e => setForm(f => ({ ...f, management: { ...f.management, supplierName: e.target.value } }))}/></label>}
                <label>Coleção<input maxLength={100} value={form.management.collection} onChange={e => setForm(f => ({ ...f, management: { ...f.management, collection: e.target.value } }))}/></label>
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

            </div>
            <div className={styles.formSection}>
              <h3>Custos e preços</h3>
              <div className="form-two">
                <label>Custo unitário de aquisição (R$)<input required readOnly={integrated&&!!initialXml} inputMode="decimal" placeholder="80,00" value={form.management.purchaseCostCents} onChange={e => setForm(f => ({ ...f, management: { ...f.management, purchaseCostCents: e.target.value } }))}/></label>
                {!integrated&&<label>Despesas adicionais por unidade (R$)<input inputMode="decimal" placeholder="0,00" value={form.management.extraCostCents} onChange={e => setForm(f => ({ ...f, management: { ...f.management, extraCostCents: e.target.value } }))}/></label>}
              </div>
              <div className="form-two">
                <label>Preço de venda (R$)<input required inputMode="decimal" placeholder="129,90" value={form.price} onChange={e => setForm(f => ({ ...f, price: e.target.value }))}/></label>
                <label>Preço promocional (R$)<input inputMode="decimal" placeholder="Opcional" value={form.promoPrice} onChange={e => setForm(f => ({ ...f, promoPrice: e.target.value }))}/></label>
              </div>
              <label>Comissão (%)<input required inputMode="decimal" placeholder="0, 12,50 ou 15%" value={form.management.commissionBps} onChange={e => setForm(f => ({ ...f, management: { ...f.management, commissionBps: e.target.value } }))}/></label>
              <div className={styles.calculated}>
                <div><small>Custo final por unidade</small><strong>{totalCost === null ? "—" : money(totalCost)}</strong></div>
                <div><small>Margem bruta no preço vigente</small><strong>{grossMargin}</strong></div>
              </div>
              <p className={styles.hint}>Margem bruta = (preço vigente − custo final) ÷ preço vigente. Não desconta comissão, taxas ou impostos.</p>
            </div>
            <div className={styles.formSection}>
              <h3>Variações e disponibilidade</h3>
            <div className="variant-editor">
              <div className="variant-editor-heading">
                <strong>Tamanhos e cores {integrated ? "recebidos" : ""}</strong>
                <button type="button" className="button button-outline button-small" onClick={() => setVariants(v => [...v, blankVariant()])}>+ Adicionar variação</button>
              </div>
              {variants.map((v, i) => (
                <div className={styles.managementVariant} key={i}>
                  <label>Tamanho<input value={v.size} onChange={e => updateVariant(i, "size", e.target.value)} required/></label>
                  <label>Cor<input value={v.color} onChange={e => updateVariant(i, "color", e.target.value)} required/></label>
                  {integrated&&initialXml&&<label>Item da nota<select value={v.xmlIndex??""} onChange={e=>{
                    const index=e.target.value===""?undefined:Number(e.target.value);
                    const line=initialXml.lines.find(l=>l.index===index);
                    setVariants(old=>old.map((v,j)=>j===i?{...v,xmlIndex:index,stock:String(line?.qty??0)}:v));
                  }}><option value="">Não recebido nesta nota</option>{initialXml.lines.filter(l=>l.index===v.xmlIndex||!variants.some(x=>x.xmlIndex===l.index)).map(l=><option key={l.index} value={l.index}>{l.name} · {l.code} · {l.qty} un.</option>)}</select></label>}
                  {integrated?<label>Quantidade recebida<input type="number" min="0" max="2147483647" step="1" value={v.stock} readOnly={!!initialXml} onChange={e => updateVariant(i, "stock", e.target.value)} required/></label>:editingId?<label>Estoque disponível<input type="number" value={v.stock} readOnly/></label>:null}
                  <label>Código de barras<input maxLength={40} placeholder="Gerado ao salvar" value={v.barcode} onChange={e => updateVariant(i, "barcode", e.target.value)}/></label>
                  <details className={styles.variantDetails}>
                    <summary>Preço e medidas específicos (opcional)</summary>
                    <p className={styles.hint}>Deixe vazio para usar os dados gerais. Preços e dimensões próprios ainda são exclusivos do cadastro físico; não publique essas variações no site.</p>
                    <div className={styles.managementVariant}>
                      {variantDetails.map(([key, label, max]) => <label key={key}>{label}<input type={max ? "number" : "text"} inputMode={max ? "numeric" : "decimal"} min={max ? 1 : undefined} max={max || undefined} step={max ? 1 : undefined} placeholder="Usar valor geral" value={v[key]} onChange={e => updateVariant(i, key, e.target.value)}/></label>)}
                    </div>
                  </details>
                  <button type="button" className="remove-button" disabled={variants.length === 1} onClick={() => setVariants(old => old.filter((_, index) => index !== i))}>Remover</button>
                </div>
              ))}
              {editingId && <p className={styles.hint}>O estoque é somente para consulta. Para acrescentar mercadorias, utilize Receber mercadorias. Variações com estoque ou histórico protegido não podem ser removidas.</p>}
            </div>

              <label>Estoque mínimo por variação<input required type="number" min="0" max="2147483647" step="1" value={form.management.minStock} onChange={e => setForm(f => ({ ...f, management: { ...f.management, minStock: e.target.value } }))}/></label>
              <label className="check-label"><input type="checkbox" checked={form.management.availablePhysical} onChange={e => setForm(f => ({ ...f, management: { ...f.management, availablePhysical: e.target.checked } }))}/> Disponível na loja física</label>
              <label className="check-label"><input type="checkbox" checked={form.publishOnline} onChange={e => setForm(f => ({ ...f, publishOnline: e.target.checked }))}/> Disponível na loja virtual</label>
            </div>
            <div className={styles.formSection}>
              <h3>Peso e embalagem</h3>
              <div className="form-two">
                <label>Peso líquido (g)<input type="number" min="1" max="30000" step="1" value={form.management.netWeightGrams} onChange={e => setForm(f => ({ ...f, management: { ...f.management, netWeightGrams: e.target.value } }))}/></label>
                <label>Peso bruto com embalagem (g)<input required type="number" min="1" max="30000" step="1" value={form.weightGrams} onChange={e => setForm(f => ({ ...f, weightGrams: e.target.value }))}/></label>
              </div>
              <div className="form-two">
                <label>Altura da embalagem (cm)<input required type="number" min="1" max="200" step="1" value={form.heightCm} onChange={e => setForm(f => ({ ...f, heightCm: e.target.value }))}/></label>
                <label>Largura da embalagem (cm)<input required type="number" min="1" max="200" step="1" value={form.widthCm} onChange={e => setForm(f => ({ ...f, widthCm: e.target.value }))}/></label>
              </div>
              <div className="form-two">
                <label>Comprimento da embalagem (cm)<input required type="number" min="1" max="200" step="1" value={form.lengthCm} onChange={e => setForm(f => ({ ...f, lengthCm: e.target.value }))}/></label>
                <label>Tipo de embalagem<input maxLength={100} placeholder="Ex.: envelope, caixa" value={form.management.packagingType} onChange={e => setForm(f => ({ ...f, management: { ...f.management, packagingType: e.target.value } }))}/></label>
              </div>
            </div>
            <details className={styles.optionalDetails}>
              <summary>Informações fiscais (quando aplicável)</summary>
              <div className="stack-form">
                <div className="form-two">
                  <label>NCM (8 dígitos)<input inputMode="numeric" pattern="[0-9]{8}" maxLength={8} value={form.management.ncm} onChange={e => setForm(f => ({ ...f, management: { ...f.management, ncm: e.target.value } }))}/></label>
                  <label>CEST (7 dígitos)<input inputMode="numeric" pattern="[0-9]{7}" maxLength={7} value={form.management.cest} onChange={e => setForm(f => ({ ...f, management: { ...f.management, cest: e.target.value } }))}/></label>
                </div>
                <label>Demais informações fiscais<textarea maxLength={1000} value={form.management.fiscalInfo} onChange={e => setForm(f => ({ ...f, management: { ...f.management, fiscalInfo: e.target.value } }))}/></label>
              </div>
            </details>
            {integrated&&<div className={styles.calculated}><div><small>Quantidade recebida</small><strong>{receivedUnits}</strong></div><div><small>Total da primeira entrada</small><strong>{initialTotal===null?"—":money(initialTotal)}</strong></div></div>}
            <button type="submit" className="button" disabled={locked}>{busy ? "Salvando..." : editingId ? "Salvar alterações" : integrated ? "Cadastrar produto e confirmar entrada" : fromReceipt ? "Cadastrar produto e voltar à entrada" : "Cadastrar produto sem estoque"}</button>
            {editingId && <button type="button" className="button button-outline" onClick={() => { resetForm(); setNotice({ text: "Edição cancelada. Nenhuma alteração foi salva." }); }}>Cancelar edição</button>}
          </fieldset>
        </form>

        <div ref={receiptRef} className={styles.receiptWorkspace} style={{display:mode === "receipt" ? undefined : "none"}}>
          <GoodsReceiptPanel products={products} selection={receiptSelection} onNewProduct={showNewProduct} onSaved={load} active={mode === "receipt"}/>
        </div>
        <div id="produtos-cadastrados" className={`panel-card ${styles.catalogList}`}>
          <h2>Produtos cadastrados</h2>
          <div className="stack-form">
            <label>Buscar por nome, marca, SKU ou código de barras<input type="search" placeholder="Ex.: AMO-0001" value={search} onChange={e => setSearch(e.target.value)}/></label>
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
                <small>{p.management?.availablePhysical === false ? "Não disponível na loja física" : "Loja física"} · {p.active ? "Publicado online" : "Não publicado online"}</small>
                {p.management ? <small>Custo cadastrado: {money(p.management.purchaseCostCents + p.management.extraCostCents)} · Comissão: {centsInput(p.management.commissionBps)}%</small> : <small>Dados de gestão ainda não preenchidos</small>}
                {p.variants.every(v => v.stock === 0) && <small>Esgotado — SKU preservado</small>}
                <small>{p.variants.map(v => `${v.size}/${v.color}: ${v.stock}`).join(" · ")}</small>
                {p.variants.some(v => v.barcode) && <small>Códigos: {p.variants.map(v => v.barcode || "—").join(" · ")}</small>}
                {p.management && p.management.minStock > 0 && p.variants.some(v => v.stock <= p.management!.minStock) && <small className={styles.editing}>Estoque no mínimo ou abaixo em uma variação</small>}
                {editingId === p.id && <small className={styles.editing}>Em edição</small>}
              </div>
              <div className={styles.actions}>
                <button type="button" className={styles.editButton} disabled={locked || fromReceipt} onClick={() => showReceipt(p.id,true)}>Repor estoque</button>
                <button type="button" className={styles.editButton} disabled={locked || fromReceipt || editingId !== null} onClick={() => edit(p)}>Editar</button>
                <button type="button" className={styles.deleteButton} disabled={locked || fromReceipt} onClick={() => openDelete(p)}>Apagar</button>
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
