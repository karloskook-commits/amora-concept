import { z } from "zod";
import { prepareReceipt, ReceiptError } from "./goods-receipt";
import { parseReceiptXml } from "./receipt-nfe";

type InitialVariant = {size:string;color:string;stock:number};
const linksSchema=z.array(z.object({variantIndex:z.number().int().min(0).max(199),xmlIndex:z.number().int().min(0).max(199)})).max(200);

/** A positive initial quantity must have a purchase document. The product
 * is created with zero stock; the receipt is the only stock mutation. */
export function prepareInitialReceipt(variants:InitialVariant[], unitCostCents:number, raw:unknown) {
  const positive=variants.flatMap((v,index)=>v.stock>0?[{v,index}]:[]);
  if(raw==null){
    if(positive.length)throw new ReceiptError("Informe a entrada inicial para cadastrar roupas com estoque. Ou cadastre sem estoque.");
    return null;
  }
  if(!positive.length)throw new ReceiptError("Informe pelo menos uma quantidade recebida maior que zero.");
  if(typeof raw!=="object" || Array.isArray(raw))throw new ReceiptError("Dados da entrada inicial inválidos.");
  const header=raw as Record<string,unknown>;
  let lines=positive.map(({v,index})=>({variantId:String(index),quantity:v.stock,unitCostCents,xmlIndex:null as number|null}));
  if(typeof header.xml==="string"&&header.xml){
    let nfe:ReturnType<typeof parseReceiptXml>;
    try{nfe=parseReceiptXml(header.xml);}catch(e){throw new ReceiptError(e instanceof Error?e.message:"XML inválido.");}
    const links=linksSchema.safeParse(header.xmlLinks);
    if(!links.success||links.data.length!==nfe.lines.length||links.data.length!==positive.length||
      new Set(links.data.map(l=>l.variantIndex)).size!==positive.length||
      new Set(links.data.map(l=>l.xmlIndex)).size!==nfe.lines.length)throw new ReceiptError("Vincule cada item do XML a uma variação desta roupa. Para notas com vários produtos, use Entrada e reposição.");
    lines=links.data.map(l=>{
      const v=variants[l.variantIndex], item=nfe.lines[l.xmlIndex];
      if(!v||!item||v.stock!==item.qty)throw new ReceiptError("Quantidade deve corresponder ao item do XML.");
      return {variantId:String(l.variantIndex),quantity:item.qty,unitCostCents:item.unitCostCents,xmlIndex:l.xmlIndex};
    });
  }
  return prepareReceipt({...header,lines});
}
