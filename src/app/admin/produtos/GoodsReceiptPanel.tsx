"use client";

import { useEffect, useMemo, useState, type FormEvent, type ChangeEvent } from "react";
import { useSession } from "@/components/SessionProvider";
import { useConfirm } from "@/components/ConfirmDialog";
import { money } from "@/lib/money";
import { parseReceiptMoney } from "@/lib/receipt-math";
import styles from "./products.module.css";

type CatalogProduct = { id:string;name:string;sku:string;description:string;management?:{manufacturerRef:string;purchaseCostCents:number}|null;variants:{id:string;sku:string;barcode:string|null;size:string;color:string;stock:number}[] };
type XmlLine = {index:number;code:string;barcode:string;name:string;qty:number;unitCostCents:number;grossCents:number};
type Nfe = {key:string;supplierName:string;supplierDocument:string;docNumber:string;series:string;purchaseDate:string;discountCents:number;freightCents:number;otherCents:number;totalCents:number;lines:XmlLine[]};
type Row = {id:string;variantId:string;quantity:string;unitCost:string;search:string;xmlIndex:number|null;grossCents:number|null;sourceLabel:string};
type History = {id:string;docNumber:string;docType:string;series:string;supplierName:string;receivedDate:string;purchaseDate:string;totalCents:number;userName:string;discountCents:number;freightCents:number;packagingCents:number;otherCents:number;paymentTerms:string;notes:string;hasXml:boolean;hasPdf:boolean;items:{id:string;productName:string;size:string;color:string;quantity:number;stockBefore:number;stockAfter:number;unitCostCents:number;allocatedCents:number;costTotalCents:number;averageCostCents:number}[];payables:{id:string;number:number;dueDate:string;amountCents:number;status:string}[]};
const today = () => new Intl.DateTimeFormat("en-CA",{timeZone:"America/Manaus",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const centsInput = (v:number)=>(v/100).toFixed(2).replace(".",",");
const norm = (s:string)=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
const emptyRow = (variantId="",unitCost=""):Row=>({id:crypto.randomUUID(),variantId,quantity:"",unitCost,search:"",xmlIndex:null,grossCents:null,sourceLabel:""});
const blankHeader=()=>({docType:"NFE",supplierName:"",supplierDocument:"",docNumber:"",series:"",accessKey:"",purchaseDate:today(),receivedDate:today(),discount:"0",freight:"0",packaging:"0",other:"0",paymentTerms:"",installments:"0",firstDue:"",notes:""});
const dateLabel=(iso:string)=>iso.split("-").reverse().join("/");

export default function GoodsReceiptPanel({products,selection,onNewProduct,onSaved,active}:{products:CatalogProduct[];selection:{productId:string;token:number;fromNew?:boolean}|null;onNewProduct:()=>void;onSaved:()=>Promise<void>;active:boolean}) {
  const askConfirm=useConfirm();
  const {request}=useSession();
  const [form,setForm]=useState(blankHeader);
  const [rows,setRows]=useState<Row[]>([]);
  const [xml,setXml]=useState("");
  const [nfeTotal,setNfeTotal]=useState<number|null>(null);
  const [pdf,setPdf]=useState("");
  const [pdfName,setPdfName]=useState("");
  const [notice,setNotice]=useState<{text:string;error?:boolean}|null>(null);
  const [busy,setBusy]=useState(false);
  const [history,setHistory]=useState<History[]>([]);
  const [page,setPage]=useState(0);
  const [hasMore,setHasMore]=useState(false);
  const [loaded,setLoaded]=useState(false);
  const [revision,setRevision]=useState(0);
  const [resumeHint,setResumeHint]=useState("");

  const options=useMemo(()=>products.flatMap(p=>p.variants.map(v=>({id:v.id,productId:p.id,productName:p.name,label:p.name+" · "+v.size+"/"+v.color+" · "+(v.barcode||v.sku),barcode:v.barcode||"",sku:v.sku,productSku:p.sku,ref:p.management?.manufacturerRef||"",description:p.description||"",stock:v.stock,cost:p.management?.purchaseCostCents}))),[products]);
  const byId=useMemo(()=>new Map(options.map(v=>[v.id,v])),[options]);
  useEffect(()=>{
    if(!active)return;
    let cancelled=false;setLoaded(false);
    void (async()=>{try{const r=await request("/api/admin/receipts?page="+page);const d=await r.json();if(!r.ok)throw new Error(d.error);if(!cancelled){setHistory(d.receipts);setHasMore(d.hasMore);}}catch(e){if(!cancelled)setNotice({text:e instanceof Error?e.message:"Não foi possível consultar entradas.",error:true});}finally{if(!cancelled)setLoaded(true);}})();
    return()=>{cancelled=true;};
  },[active,page,revision,request]);
  useEffect(()=>{
    if(!selection)return;
    const list=options.filter(v=>v.productId===selection.productId);
    if(!list.length)return;
    if(xml){
      if(selection.fromNew)setResumeHint("Produto cadastrado! O XML e os vínculos anteriores foram preservados. Selecione a cor e o tamanho da nova roupa no item correspondente da nota.");
      return;
    }
    if(selection.fromNew)setResumeHint("Produto cadastrado! Os dados anteriores foram preservados. Confira a variação, a quantidade e o custo da nova roupa abaixo.");
    setRows(old=>{
      const available=list.filter(v=>!old.some(r=>r.variantId===v.id));
      if(!available.length)return old;
      // Only auto-select a variation when the product has exactly one.
      // Reuse a completely empty item; never replace a partially filled one.
      const single=list.length===1?available[0]:undefined;
      const next={...emptyRow(single?.id??"",single?.cost===undefined?"":centsInput(single.cost)),search:list[0].productName};
      const empty=old.findIndex(r=>!r.variantId&&!r.quantity&&!r.unitCost&&!r.search&&!r.sourceLabel);
      return empty<0?[...old,next]:old.map((r,i)=>i===empty?next:r);
    });
    // Each explicit selection adds a product only once per click, preserving the draft.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[selection]);

  // The draft lives in memory; warn on a reload or browser/tab close.
  useEffect(()=>{
    const dirty=rows.length>0||!!xml||!!pdf||!!form.docNumber||!!form.series||!!form.accessKey||!!form.firstDue||!!form.supplierName||!!form.supplierDocument||!!form.notes||!!form.paymentTerms||
      [form.discount,form.freight,form.packaging,form.other,form.installments].some(x=>Number(x.replace(",","."))!==0);
    if(!dirty)return;
    const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue="";};
    window.addEventListener("beforeunload",warn);
    return()=>window.removeEventListener("beforeunload",warn);
  },[rows,xml,pdf,form]);

  const updateHeader=(key:keyof typeof form,value:string)=>{setNotice(null);setForm(f=>({...f,[key]:value}));};
  const updateRow=(id:string,patch:Partial<Row>)=>{setNotice(null);setRows(old=>old.map(r=>r.id===id?{...r,...patch}:r));};
  const changeVariant=(row:Row,id:string)=>{
    const v=byId.get(id);
    updateRow(row.id,{variantId:id,...(!xml&&(row.variantId!==id||row.unitCost==="")?{unitCost:v?.cost===undefined?"":centsInput(v.cost)}:{})});
  };
  function reset(){setResumeHint("");setForm(blankHeader());setRows([]);setXml("");setNfeTotal(null);setPdf("");setPdfName("");}
  const amount=(s:string)=>parseReceiptMoney(s.trim()||"0");
  let subtotal:number|null=0,total:number|null=0;
  try{
    subtotal=rows.reduce((sum,r)=>sum+(r.grossCents??(Number(r.quantity||"0")*amount(r.unitCost))),0);
    total=subtotal-amount(form.discount)+amount(form.freight)+amount(form.packaging)+amount(form.other);
    if(!Number.isSafeInteger(total)||total<0||!Number.isSafeInteger(subtotal))throw new Error();
  }catch{subtotal=null;total=null;}

  async function importXml(e:ChangeEvent<HTMLInputElement>){
    const file=e.target.files?.[0];e.target.value="";if(!file||busy)return;
    if(rows.length&&!(await askConfirm("Substituir os itens do rascunho pelo XML? Nenhuma entrada foi confirmada.", { confirmLabel: "Substituir", danger: true })))return;
    setBusy(true);setNotice(null);
    try{
      if(file.size>1_000_000)throw new Error("O XML deve ter até 1 MB.");
      const contents=await file.text();
      const r=await request("/api/admin/receipts",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({previewXml:contents})});
      const d=await r.json();if(!r.ok)throw new Error(d.error);
      const n:Nfe=d.nfe;
      setForm({...blankHeader(),supplierName:n.supplierName,supplierDocument:n.supplierDocument,docNumber:n.docNumber,series:n.series,accessKey:n.key,purchaseDate:n.purchaseDate,discount:centsInput(n.discountCents),freight:centsInput(n.freightCents),other:centsInput(n.otherCents)});
      setRows(n.lines.map(l=>{
        const match=options.filter(v=>(l.barcode&&norm(l.barcode)===norm(v.barcode))||(l.code&&norm(l.code)===norm(v.sku)));
        return {...emptyRow(match.length===1?match[0].id:"",centsInput(l.unitCostCents)),quantity:String(l.qty),xmlIndex:l.index,grossCents:l.grossCents,sourceLabel:l.name+" · "+l.code+(l.barcode?" · "+l.barcode:"")};
      }));
      setXml(contents);setNfeTotal(n.totalCents);setPdf("");setPdfName("");
      setNotice({text:"XML lido. Confira o documento e vincule cada item à cor e tamanho corretos. Nenhum estoque foi alterado."});
    }catch(e){setNotice({text:e instanceof Error?e.message:"Não foi possível importar.",error:true});}finally{setBusy(false);}
  }
  async function attachPdf(e:ChangeEvent<HTMLInputElement>){
    const file=e.target.files?.[0];e.target.value="";if(!file)return;
    if(file.size>3_000_000||!file.name.toLowerCase().endsWith(".pdf")){setNotice({text:"Selecione um PDF de até 3 MB.",error:true});return;}
    setBusy(true);
    try{const bytes=new Uint8Array(await file.arrayBuffer());let raw="";for(let i=0;i<bytes.length;i+=8192)raw+=String.fromCharCode(...bytes.subarray(i,i+8192));setPdf(btoa(raw));setPdfName(file.name);}
    catch{setNotice({text:"Falha ao ler o PDF.",error:true});}finally{setBusy(false);}
  }
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();if(busy)return;
    if(!rows.length||rows.some(r=>!r.variantId||!r.quantity)){setNotice({text:"Selecione as variações e informe as quantidades.",error:true});return;}
    if(!(await askConfirm("Confirmar entrada e somar as quantidades ao estoque?", { confirmLabel: "Confirmar entrada" })))return;
    setBusy(true);setNotice(null);
    try{
      const payload={...form,supplierDocument:form.supplierDocument.replace(/\D/g,""),discountCents:amount(form.discount),freightCents:amount(form.freight),packagingCents:amount(form.packaging),otherCents:amount(form.other),installments:Number(form.installments),xml,pdfBase64:pdf,lines:rows.map(r=>({variantId:r.variantId,quantity:Number(r.quantity),unitCostCents:parseReceiptMoney(r.unitCost),xmlIndex:r.xmlIndex}))};
      const r=await request("/api/admin/receipts",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
      const d=await r.json();if(!r.ok)throw new Error(d.error||"Não foi possível confirmar.");
      reset();setNotice({text:"Entrada confirmada! Estoque atualizado: "+money(d.receipt.totalCents)+" de aquisição."});
      setPage(0);setRevision(v=>v+1);await onSaved();
    }catch(e){setNotice({text:e instanceof Error?e.message:"Falha ao confirmar entrada. Confira o histórico antes de repetir.",error:true});}finally{setBusy(false);}
  }
  async function download(id:string,format:"xml"|"pdf"){
    try{const r=await request("/api/admin/receipts?document="+encodeURIComponent(id)+"&format="+format);if(!r.ok)throw new Error("Não foi possível baixar o anexo.");const url=URL.createObjectURL(await r.blob());const a=document.createElement("a");a.href=url;a.download="entrada-"+id+"."+format;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
    catch(e){setNotice({text:e instanceof Error?e.message:"Erro ao baixar.",error:true});}
  }

  return <div className="stack-form">
    <form className={`panel-card stack-form ${styles.form}`} onSubmit={submit}>
      <h2>Receber mercadorias</h2>
      {notice&&<p role={notice.error?"alert":"status"} className={notice.error?styles.error:styles.success}>{notice.text}</p>}
      <fieldset disabled={busy} className="stack-form">
        <div className={styles.formSection}>
          <h3>Documento de origem</h3>
          <div className="form-two">
            <label>Importar XML da NF-e<input type="file" accept=".xml,text/xml,application/xml" onChange={importXml}/></label>
            <label>Anexar documento PDF (opcional)<input type="file" accept=".pdf,application/pdf" onChange={attachPdf}/></label>
          </div>
          {xml&&<small>XML anexado. Número, série, data e itens vieram da nota.</small>}
          {pdfName&&<small>{pdfName} <button type="button" className="remove-button" onClick={()=>{setPdf("");setPdfName("");}}>Remover PDF</button></small>}
          <div className="form-two">
            <label>Tipo<select value={form.docType} disabled={!!xml} onChange={e=>setForm(f=>({...f,docType:e.target.value,series:"",accessKey:""}))}><option value="NFE">Nota fiscal (NF-e)</option><option value="ROMANEIO">Romaneio</option></select></label>
            <label>Número do documento<input required readOnly={!!xml} value={form.docNumber} onChange={e=>updateHeader("docNumber",e.target.value)}/></label>
          </div>
          {form.docType==="NFE"&&<div className="form-two">
            <label>Série<input required readOnly={!!xml} value={form.series} onChange={e=>updateHeader("series",e.target.value)}/></label>
            <label>Chave de acesso (opcional)<input maxLength={44} readOnly={!!xml} value={form.accessKey} onChange={e=>updateHeader("accessKey",e.target.value)}/></label>
          </div>}
          <div className="form-two">
            <label>Fornecedor<input required value={form.supplierName} onChange={e=>updateHeader("supplierName",e.target.value)}/></label>
            <label>CPF/CNPJ do fornecedor<input required readOnly={!!xml} value={form.supplierDocument} onChange={e=>updateHeader("supplierDocument",e.target.value)}/></label>
          </div>
          <div className="form-two">
            <label>Data da compra<input required type="date" readOnly={!!xml} value={form.purchaseDate} onChange={e=>updateHeader("purchaseDate",e.target.value)}/></label>
            <label>Data do recebimento<input required type="date" value={form.receivedDate} onChange={e=>updateHeader("receivedDate",e.target.value)}/></label>
          </div>
        </div>
        <div className={`${styles.formSection} ${styles.receiptItems}`} id="produtos-recebidos">
          <div className="variant-editor-heading"><h3>Produtos recebidos</h3><button type="button" className="button button-outline button-small" onClick={onNewProduct}>+ Cadastrar roupa que falta</button></div>
          <p className={styles.hint}>{xml?"Vincule cada item do XML a uma variação. As quantidades e os custos vêm da nota.":"Adicione uma linha para cada combinação de roupa, cor e tamanho recebida nesta compra."}</p>
          {resumeHint&&<p role="status" className={styles.success}>{resumeHint}</p>}
          {!rows.length&&<p>Adicione os produtos que chegaram. O estoque será somado, não substituído.</p>}
          {rows.map((row,i)=>{
            const selected=byId.get(row.variantId);const search=norm(row.search);
            const filtered=options.filter(v=>v.id===row.variantId||!search||norm([v.label,v.ref,v.productSku,v.sku,v.barcode,v.description].join(" ")).includes(search));
            return <div className={styles.receiptRow} key={row.id}>
              <strong>Item {i+1}</strong>{row.sourceLabel&&<small>{row.sourceLabel}</small>}
              <label>Buscar por nome, referência, SKU ou código de barras<input value={row.search} onChange={e=>updateRow(row.id,{search:e.target.value})}/></label>
              <label>Produto e variação<select required value={row.variantId} onChange={e=>changeVariant(row,e.target.value)}><option value="">Selecione a roupa, a cor e o tamanho</option>{filtered.map(v=><option key={v.id} value={v.id}>{v.label}</option>)}</select></label>
              <div className="form-two">
                <label>Quantidade recebida<input required type="number" min="1" step="1" readOnly={!!xml} value={row.quantity} onChange={e=>updateRow(row.id,{quantity:e.target.value})}/></label>
                <label>Custo unitário (R$)<input required inputMode="decimal" readOnly={!!xml} value={row.unitCost} onChange={e=>updateRow(row.id,{unitCost:e.target.value})}/></label>
              </div>
              {!xml&&selected&&<small>O custo cadastrado é uma sugestão. Confira o custo desta compra.</small>}
              {selected&&<small>Estoque disponível atual: {selected.stock} · Entrada: {Number(row.quantity)||0} (saldo confirmado no servidor)</small>}
              {!xml&&<button type="button" className="remove-button" onClick={()=>setRows(old=>old.filter(r=>r.id!==row.id))}>Remover item</button>}
            </div>;
          })}
          {!xml&&<button type="button" className="button button-outline" onClick={()=>setRows(old=>[...old,emptyRow()])}>+ Adicionar produto à entrada</button>}
        </div>
        <div className={styles.formSection}>
          <h3>Custos da entrada</h3>
          <div className="form-two">{([["discount","Descontos"],["freight","Frete"],["packaging","Embalagens"],["other","Outras despesas"]] as const).map(([key,label])=><label key={key}>{label} (R$)<input inputMode="decimal" readOnly={!!xml && (key==="discount"||key==="freight")} value={form[key]} onChange={e=>updateHeader(key,e.target.value)}/></label>)}</div>
          <div className={styles.calculated}><div><small>Mercadorias</small><strong>{subtotal===null?"—":money(subtotal)}</strong></div><div><small>Total da entrada</small><strong>{total===null?"—":money(total)}</strong></div></div>
          {nfeTotal!==null&&<small>Total da NF-e: {money(nfeTotal)}. Se houver embalagens nas outras despesas, redistribua entre esses dois campos sem alterar a soma.</small>}
        </div>
        <details className={styles.optionalDetails}>
          <summary>Condições de pagamento e observações</summary>
          <div className="stack-form">
            <label>Condições de pagamento<input placeholder="Ex.: 30/60/90 dias" value={form.paymentTerms} onChange={e=>updateHeader("paymentTerms",e.target.value)}/></label>
            <div className="form-two">
              <label>Parcelas a pagar (0 = não gerar)<input type="number" min="0" max="60" step="1" value={form.installments} onChange={e=>updateHeader("installments",e.target.value)}/></label>
              {Number(form.installments)>0&&<label>Primeiro vencimento<input type="date" value={form.firstDue} onChange={e=>updateHeader("firstDue",e.target.value)}/></label>}
            </div>
            <label>Observações<textarea value={form.notes} onChange={e=>updateHeader("notes",e.target.value)}/></label>
          </div>
        </details>
        <button type="submit" className="button" disabled={busy||!rows.length||total===null}>{busy?"Processando...":"Confirmar entrada de mercadorias"}</button>
        <button type="button" className="button button-outline" onClick={async()=>{if(await askConfirm("Limpar esta entrada não confirmada?", { confirmLabel: "Limpar", danger: true })){reset();setNotice(null);}}}>Limpar rascunho</button>
      </fieldset>
    </form>
    <div className="panel-card stack-form">
      <h2>Histórico de entradas</h2>
      {!loaded?<p>Carregando histórico...</p>:!history.length?<p>Nenhuma entrada registrada nesta página.</p>:history.map(r=><details className={styles.optionalDetails} key={r.id}>
        <summary>{r.docType==="NFE"?"NF-e":"Romaneio"} {r.docNumber}{r.series?" / "+r.series:""} · {r.supplierName} · {money(r.totalCents)}</summary>
        <p>Compra: {dateLabel(r.purchaseDate)} · Recebimento: {dateLabel(r.receivedDate)} · Responsável: {r.userName}</p>
        <p>Desconto: {money(r.discountCents)} · Frete: {money(r.freightCents)} · Embalagens: {money(r.packagingCents)} · Outras despesas: {money(r.otherCents)}</p>
        {r.paymentTerms&&<p>Pagamento: {r.paymentTerms}</p>}{r.notes&&<p>Observações: {r.notes}</p>}
        {r.items.map(i=><div className={styles.receiptRow} key={i.id}><strong>{i.productName} · {i.size}/{i.color}</strong><small>Estoque: {i.stockBefore} + {i.quantity} = {i.stockAfter}</small><small>Custo unitário: {money(i.unitCostCents)} · Rateio: {money(i.allocatedCents)} · Custo médio: {money(i.averageCostCents)}</small></div>)}
        {!!r.payables.length&&<div><strong>Contas a pagar geradas</strong>{r.payables.map(p=><p key={p.id}>{p.number} · {dateLabel(p.dueDate)} · {money(p.amountCents)} · {p.status}</p>)}</div>}
        {r.hasXml&&<button type="button" className="button button-outline button-small" onClick={()=>void download(r.id,"xml")}>Baixar XML</button>}
        {r.hasPdf&&<button type="button" className="button button-outline button-small" onClick={()=>void download(r.id,"pdf")}>Baixar PDF</button>}
      </details>)}
      <div className="form-two"><button type="button" className="button button-outline" disabled={!page} onClick={()=>setPage(p=>p-1)}>Anterior</button><button type="button" className="button button-outline" disabled={!hasMore} onClick={()=>setPage(p=>p+1)}>Próxima</button></div>
    </div>
  </div>;
}
