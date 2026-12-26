import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { LIMIT, receiptCosts, movingAverage, documentIdentity, allocateCents, validDate, addReceiptMonths } from "./receipt-math";
import { parseReceiptXml } from "./receipt-nfe";

export class ReceiptError extends Error {}
export class DuplicateReceiptError extends ReceiptError {}
const amount = z.number().int().min(0).max(LIMIT);
const day = z.string().refine(validDate,"Data inválida.");
export const receiptInput = z.object({
  docType:z.enum(["NFE","ROMANEIO"]), docNumber:z.string().trim().min(1).max(80),
  series:z.string().trim().max(10).default(""), accessKey:z.string().trim().regex(/^(?:\d{44})?$/).default(""),
  supplierName:z.string().trim().min(2).max(200), supplierDocument:z.string().trim().regex(/^(?:\d{11}|\d{14})$/,"Informe o CPF ou CNPJ do fornecedor."),
  purchaseDate:day, receivedDate:day, discountCents:amount, freightCents:amount, packagingCents:amount, otherCents:amount,
  paymentTerms:z.string().trim().max(400).default(""), notes:z.string().trim().max(2000).default(""),
  installments:z.number().int().min(0).max(60).default(0), firstDue:z.string().default(""),
  xml:z.string().max(1_000_000).default(""), pdfBase64:z.string().max(4_000_000).default(""),
  lines:z.array(z.object({variantId:z.string().min(1).max(100),quantity:z.number().int().min(1).max(LIMIT),unitCostCents:amount,xmlIndex:z.number().int().min(0).max(199).nullable().default(null)})).min(1).max(200),
}).superRefine((v,ctx)=>{
  if(v.receivedDate<v.purchaseDate)ctx.addIssue({code:"custom",path:["receivedDate"],message:"Recebimento não pode anteceder a compra."});
  if(v.docType==="NFE"&&(!v.supplierDocument||!/^\d{1,9}$/.test(v.docNumber)||!/^\d{1,3}$/.test(v.series)))ctx.addIssue({code:"custom",path:["docNumber"],message:"NF-e exige CPF/CNPJ do emitente, número e série."});
  if(v.docType==="ROMANEIO"&&(v.xml||v.accessKey))ctx.addIssue({code:"custom",path:["xml"],message:"XML e chave são exclusivos da NF-e."});
  if(v.installments>0&&!validDate(v.firstDue))ctx.addIssue({code:"custom",path:["firstDue"],message:"Informe o primeiro vencimento."});
});

export function prepareReceipt(body:unknown) {
    const parsed=receiptInput.safeParse(body);
    if(!parsed.success)throw new ReceiptError(parsed.error.issues[0]?.message||"Confira os dados.");
    const d=parsed.data;
    const nfe=d.xml?parseReceiptXml(d.xml):null;
    if(nfe && (d.supplierDocument!==nfe.supplierDocument||d.docNumber!==nfe.docNumber||d.series!==nfe.series||d.accessKey!==nfe.key||d.purchaseDate!==nfe.purchaseDate))throw new ReceiptError("Identificação deve corresponder ao XML. Importe novamente.");
    if(nfe && (d.discountCents!==nfe.discountCents||d.freightCents!==nfe.freightCents||d.packagingCents+d.otherCents!==nfe.otherCents))throw new ReceiptError("Descontos, frete e outras despesas devem corresponder ao XML.");
    if(nfe && (d.lines.length!==nfe.lines.length||new Set(d.lines.map(l=>l.xmlIndex)).size!==nfe.lines.length))throw new ReceiptError("Vincule todos os itens do XML a uma variação.");
    if(d.pdfBase64){
      if(!/^[A-Za-z0-9+/]+={0,2}$/.test(d.pdfBase64)||!Buffer.from(d.pdfBase64,"base64").subarray(0,5).equals(Buffer.from("%PDF-")))throw new ReceiptError("Anexo PDF inválido.");
    }
    const gross=d.lines.map(l=>{
      if(nfe){
        const source=l.xmlIndex===null?undefined:nfe.lines[l.xmlIndex];
        if(!source||source.qty!==l.quantity||source.unitCostCents!==l.unitCostCents)throw new ReceiptError("Quantidade e custo de cada item devem corresponder ao XML. Confira os vínculos.");
        return source.grossCents;
      }
      const total=l.quantity*l.unitCostCents;
      if(!Number.isSafeInteger(total)||total>LIMIT)throw new ReceiptError("Total de item fora do limite.");
      return total;
    });
    let costs:number[];
    try { costs=receiptCosts(gross,d.lines.map(l=>l.quantity),d.discountCents,d.freightCents+d.packagingCents+d.otherCents); } catch (e) { throw new ReceiptError(e instanceof Error?e.message:"Custos inválidos."); }
    const total=costs.reduce((a,b)=>a+b,0);
    if(nfe&&total!==nfe.totalCents)throw new ReceiptError("O total deve corresponder ao valor da NF-e. Confira despesas e descontos.");
    if(d.installments>0&&total<d.installments)throw new ReceiptError("Valor insuficiente para a quantidade de parcelas.");
    return {d,gross,costs,total};
}

export async function recordReceipt(tx:Prisma.TransactionClient, user:{id:string;name:string}, prepared:ReturnType<typeof prepareReceipt>) {
    const {d,gross,costs,total}=prepared;
      const receipt=await tx.goodsReceipt.create({data:{
        documentIdentity:documentIdentity(d.docType,d.supplierName,d.supplierDocument,d.docType==="NFE"?d.series:"",d.docNumber),
        accessKey:d.accessKey||null,docType:d.docType,docNumber:d.docNumber,series:d.docType==="NFE"?d.series:"",supplierName:d.supplierName,supplierDocument:d.supplierDocument,
        purchaseDate:d.purchaseDate,receivedDate:d.receivedDate,discountCents:d.discountCents,freightCents:d.freightCents,packagingCents:d.packagingCents,otherCents:d.otherCents,totalCents:total,
        paymentTerms:d.paymentTerms,notes:d.notes,xml:d.xml||null,pdfBase64:d.pdfBase64||null,hasXml:!!d.xml,hasPdf:!!d.pdfBase64,userId:user.id,userName:user.name,
      }});
      for(const [i,line] of d.lines.entries()){
        const variant=await tx.productVariant.findUnique({where:{id:line.variantId},include:{product:{include:{management:true}},receiptCost:true}});
        if(!variant||!variant.product.management)throw new ReceiptError("Cadastre os dados de gestão e comissão de cada produto antes da entrada.");
        if(variant.stock<0||variant.stock>LIMIT-line.quantity)throw new ReceiptError("Quantidade excede o limite de estoque disponível.");
        const reserved=await tx.orderItem.aggregate({where:{variantId:variant.id,order:{stockReserved:true,status:"AGUARDANDO_PAGAMENTO",paymentStatus:"PENDENTE"}},_sum:{quantity:true}});
        const oldQty=variant.stock+(reserved._sum.quantity??0);
        if(oldQty+line.quantity>LIMIT)throw new ReceiptError("Estoque físico excede o limite.");
        const previous=variant.receiptCost?.averageCostCents??(variant.product.management.purchaseCostCents+variant.product.management.extraCostCents);
        const average=movingAverage(oldQty,previous,line.quantity,costs[i]);
        const changed=await tx.productVariant.updateMany({where:{id:variant.id,stock:variant.stock},data:{stock:{increment:line.quantity}}});
        if(changed.count!==1)throw new ReceiptError("O estoque mudou durante a entrada. Atualize e tente novamente.");
        await tx.variantStockCost.upsert({where:{variantId:variant.id},create:{variantId:variant.id,averageCostCents:average},update:{averageCostCents:average}});
        await tx.goodsReceiptItem.create({data:{receiptId:receipt.id,variantId:variant.id,productName:variant.product.name,sku:variant.sku,size:variant.size,color:variant.color,quantity:line.quantity,unitCostCents:line.unitCostCents,grossCents:gross[i],allocatedCents:costs[i]-gross[i],costTotalCents:costs[i],stockBefore:variant.stock,stockAfter:variant.stock+line.quantity,averageCostCents:average}});
      }
      if(d.installments>0){
        const shares=allocateCents(total,Array(d.installments).fill(1));
        await tx.goodsReceiptPayable.createMany({data:shares.map((amountCents,i)=>({receiptId:receipt.id,number:i+1,dueDate:addReceiptMonths(d.firstDue,i),amountCents}))});
      }
      return {id:receipt.id,totalCents:total};
}

export async function assertUniqueReceipt(tx:Prisma.TransactionClient, prepared:ReturnType<typeof prepareReceipt>) {
  const d=prepared.d;
  const existing=await tx.goodsReceipt.findFirst({where:{OR:[
    {documentIdentity:documentIdentity(d.docType,d.supplierName,d.supplierDocument,d.docType==="NFE"?d.series:"",d.docNumber)},
    ...(d.accessKey?[{accessKey:d.accessKey}]:[])
  ]},select:{id:true}});
  if(existing)throw new DuplicateReceiptError("Nota fiscal ou romaneio já lançado. Confira o histórico.");
}
