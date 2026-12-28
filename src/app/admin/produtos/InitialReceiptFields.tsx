"use client";
import { useState, type ChangeEvent } from "react";
import { useSession } from "@/components/SessionProvider";
import { useConfirm } from "@/components/ConfirmDialog";
import styles from "./products.module.css";

export type InitialXml = {key:string;supplierName:string;supplierDocument:string;docNumber:string;series:string;purchaseDate:string;discountCents:number;freightCents:number;otherCents:number;totalCents:number;lines:{index:number;name:string;code:string;qty:number;unitCostCents:number;grossCents:number}[]};
const today=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Manaus",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
export const initialHeader=()=>({docType:"NFE",docNumber:"",series:"",accessKey:"",supplierName:"",supplierDocument:"",purchaseDate:today(),receivedDate:today(),discount:"0",freight:"0",packaging:"0",other:"0",paymentTerms:"",installments:"0",firstDue:"",notes:"",xml:"",pdfBase64:"",pdfName:""});
export type InitialHeader=ReturnType<typeof initialHeader>;
const cents=(v:number)=>(v/100).toFixed(2).replace(".",",");
export default function InitialReceiptFields({header,setHeader,xmlData,onXml,onClearXml,onBusy}:{header:InitialHeader;setHeader:(v:InitialHeader)=>void;xmlData:InitialXml|null;onXml:(n:InitialXml)=>void;onClearXml:()=>void;onBusy:(v:boolean)=>void}){
  const askConfirm=useConfirm();
  const {request}=useSession();
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const update=(key:keyof InitialHeader,value:string)=>setHeader({...header,[key]:value});
  const start=()=>{setBusy(true);onBusy(true);setError("");};
  const finish=()=>{setBusy(false);onBusy(false);};
  async function importXml(e:ChangeEvent<HTMLInputElement>){
    const f=e.target.files?.[0];e.target.value="";if(!f||busy)return;
    if(!(await askConfirm("Importar o XML? As quantidades serão definidas pelos itens da nota e precisam ser vinculadas às variações abaixo.", { confirmLabel: "Importar" })))return;
    start();
    try{
      if(f.size>1_000_000)throw new Error("XML deve ter até 1 MB.");
      const xml=await f.text();
      const r=await request("/api/admin/receipts",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({previewXml:xml})});
      const d=await r.json();if(!r.ok)throw new Error(d.error);
      const n:InitialXml=d.nfe;
      setHeader({...initialHeader(),receivedDate:header.receivedDate,supplierName:n.supplierName,supplierDocument:n.supplierDocument,docNumber:n.docNumber,series:n.series,accessKey:n.key,purchaseDate:n.purchaseDate,discount:cents(n.discountCents),freight:cents(n.freightCents),other:cents(n.otherCents),xml});
      onXml(n);
    }catch(e){setError(e instanceof Error?e.message:"Falha ao importar XML.");}finally{finish();}
  }
  async function attachPdf(e:ChangeEvent<HTMLInputElement>){
    const f=e.target.files?.[0];e.target.value="";if(!f||busy)return;
    start();
    try{
      if(f.size>3_000_000||!f.name.toLowerCase().endsWith(".pdf"))throw new Error("Selecione um PDF de até 3 MB.");
      const bytes=new Uint8Array(await f.arrayBuffer());let raw="";for(let i=0;i<bytes.length;i+=8192)raw+=String.fromCharCode(...bytes.subarray(i,i+8192));
      setHeader({...header,pdfBase64:btoa(raw),pdfName:f.name});
    }catch(e){setError(e instanceof Error?e.message:"Falha ao anexar PDF.");}finally{finish();}
  }
  return <div className={styles.formSection}>
    <h3>Documento da primeira entrada</h3>
    <p className={styles.hint}>Para uma única roupa, importe sua NF-e ou informe manualmente a nota ou romaneio. Se a nota tiver modelos diferentes, registre tudo pela aba Entrada e reposição.</p>
    {error&&<p role="alert" className={styles.error}>{error}</p>}
    <div className="form-two">
      <label>Importar XML da NF-e<input disabled={busy} type="file" accept=".xml,text/xml,application/xml" onChange={importXml}/></label>
      <label>Anexar PDF (opcional)<input disabled={busy} type="file" accept=".pdf,application/pdf" onChange={attachPdf}/></label>
    </div>
    {xmlData&&<p className={styles.hint}>XML importado: {xmlData.lines.length} item(ns). Vincule cada item a uma combinação de tamanho e cor. <button type="button" className="remove-button" onClick={()=>{setHeader(initialHeader());onClearXml();}}>Remover XML</button></p>}
    {header.pdfName&&<p>{header.pdfName} <button type="button" className="remove-button" onClick={()=>setHeader({...header,pdfName:"",pdfBase64:""})}>Remover PDF</button></p>}
    <div className="form-two">
      <label>Tipo<select disabled={!!xmlData} value={header.docType} onChange={e=>setHeader({...header,docType:e.target.value,series:"",accessKey:""})}><option value="NFE">Nota fiscal (NF-e)</option><option value="ROMANEIO">Romaneio</option></select></label>
      <label>Número<input required readOnly={!!xmlData} value={header.docNumber} onChange={e=>update("docNumber",e.target.value)}/></label>
    </div>
    {header.docType==="NFE"&&<div className="form-two">
      <label>Série<input required readOnly={!!xmlData} value={header.series} onChange={e=>update("series",e.target.value)}/></label>
      <label>Chave de acesso (opcional)<input readOnly={!!xmlData} maxLength={44} value={header.accessKey} onChange={e=>update("accessKey",e.target.value)}/></label>
    </div>}
    <div className="form-two">
      <label>Fornecedor<input required maxLength={200} readOnly={!!xmlData} value={header.supplierName} onChange={e=>update("supplierName",e.target.value)}/></label>
      <label>CPF/CNPJ do fornecedor<input required readOnly={!!xmlData} value={header.supplierDocument} onChange={e=>update("supplierDocument",e.target.value)}/></label>
    </div>
    <div className="form-two">
      <label>Data da compra<input required type="date" readOnly={!!xmlData} value={header.purchaseDate} onChange={e=>update("purchaseDate",e.target.value)}/></label>
      <label>Data de recebimento<input required type="date" value={header.receivedDate} onChange={e=>update("receivedDate",e.target.value)}/></label>
    </div>
    <div className="form-two">{([["discount","Descontos"],["freight","Frete"],["packaging","Embalagens"],["other","Outras despesas"]] as const).map(([key,label])=><label key={key}>{label} (R$)<input inputMode="decimal" readOnly={!!xmlData&&(key==="discount"||key==="freight")} value={header[key]} onChange={e=>update(key,e.target.value)}/></label>)}</div>
    {xmlData&&<small>Embalagens e outras despesas podem ser redistribuídas sem mudar a soma do XML.</small>}
    <details className={styles.optionalDetails}>
      <summary>Condições de pagamento (opcional)</summary>
      <div className="stack-form">
        <label>Condições de pagamento<input value={header.paymentTerms} onChange={e=>update("paymentTerms",e.target.value)}/></label>
        <div className="form-two">
          <label>Parcelas a pagar (0 = não gerar)<input type="number" min="0" max="60" step="1" value={header.installments} onChange={e=>update("installments",e.target.value)}/></label>
          {Number(header.installments)>0&&<label>Primeiro vencimento<input type="date" required value={header.firstDue} onChange={e=>update("firstDue",e.target.value)}/></label>}
        </div>
        <label>Observações<textarea value={header.notes} onChange={e=>update("notes",e.target.value)}/></label>
      </div>
    </details>
  </div>;
}
