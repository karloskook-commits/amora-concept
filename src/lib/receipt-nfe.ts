import { XMLParser, XMLValidator } from "fast-xml-parser";
import { LIMIT, validDate } from "./receipt-math";
const asList = <T>(value:T|T[]|undefined):T[] => value === undefined ? [] : Array.isArray(value) ? value : [value];
function cents(v:unknown, required=false) {
  const text = String(v ?? "");
  if (!text && !required) return 0;
  if (!/^\d+(?:\.\d+)?$/.test(text)) throw new Error("Valor inválido no XML.");
  const n=Math.round(Number(text)*100);
  if(!Number.isSafeInteger(n)||n<0||n>LIMIT) throw new Error("Valor fora do limite no XML.");
  return n;
}
export function parseReceiptXml(xml:string) {
  if(xml.length>1_000_000 || /<!\s*(?:DOCTYPE|ENTITY)/i.test(xml) || XMLValidator.validate(xml)!==true) throw new Error("XML inválido ou acima de 1 MB.");
  const parser=new XMLParser({ignoreAttributes:false,removeNSPrefix:true,parseTagValue:false,trimValues:true,processEntities:false});
  const doc=parser.parse(xml);
  const root=doc.nfeProc ?? doc;
  const inf=root.NFe?.infNFe;
  if(!inf?.ide || !inf?.emit) throw new Error("Arquivo não contém uma NF-e.");
  if(String(inf.ide.mod)!=="55") throw new Error("Importe uma NF-e modelo 55.");
  const key=String(inf["@_Id"]??"").replace(/^NFe/,"");
  const protocol=String(root.protNFe?.infProt?.chNFe??key);
  const supplierName=String(inf.emit.xNome??"").trim();
  const supplierDocument=String(inf.emit.CNPJ??inf.emit.CPF??"");
  const docNumber=String(inf.ide.nNF??"");
  const series=String(inf.ide.serie??"");
  const purchaseDate=String(inf.ide.dhEmi??inf.ide.dEmi??"").slice(0,10);
  if(!/^\d{44}$/.test(key)||protocol!==key||!/^\d{11}$|^\d{14}$/.test(supplierDocument)||!supplierName||!/^\d{1,9}$/.test(docNumber)||!/^\d{1,3}$/.test(series)||!validDate(purchaseDate)) throw new Error("Identificação da NF-e incompleta.");
  const lines=asList<any>(inf.det).map((line,index)=>{
    const p=line?.prod;
    if(!p) throw new Error("Item de NF-e inválido.");
    const qty=Number(p.qCom);
    if(!Number.isSafeInteger(qty)||qty<1||qty>LIMIT) throw new Error("Quantidade fracionada ou inválida: registre manualmente após conferência.");
    const grossCents=cents(p.vProd,true);
    return {index,code:String(p.cProd??""),barcode:String(p.cEAN??"").replace(/^SEM GTIN$/i,""),name:String(p.xProd??""),qty,unitCostCents:cents(p.vUnCom,true),grossCents};
  });
  if(!lines.length||lines.length>200) throw new Error("NF-e deve conter entre 1 e 200 itens.");
  const icms=inf.total?.ICMSTot;
  const subtotal=lines.reduce((n,l)=>n+l.grossCents,0);
  const discountCents=cents(icms?.vDesc),freightCents=cents(icms?.vFrete);
  const totalCents=cents(icms?.vNF,true);
  const otherCents=totalCents-subtotal+discountCents-freightCents;
  if(otherCents<0 || discountCents>subtotal || subtotal>LIMIT || otherCents>LIMIT) throw new Error("Totais da NF-e exigem lançamento manual e conferência.");
  return {key,supplierName,supplierDocument,docNumber,series,purchaseDate,discountCents,freightCents,otherCents,totalCents,lines};
}
