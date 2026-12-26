import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { prepareReceipt, recordReceipt, assertUniqueReceipt, DuplicateReceiptError } from "@/lib/goods-receipt";
import { parseReceiptXml } from "@/lib/receipt-nfe";

const headers = { "Cache-Control": "private, no-store" };
const error = (message:string,status=400) => NextResponse.json({error:message},{status,headers});
export async function GET(request:NextRequest) {
  if(!(await requireAdmin()))return error("Acesso restrito.",403);
  const document=request.nextUrl.searchParams.get("document");
  if(document){
    const row=await prisma.goodsReceipt.findUnique({where:{id:document},select:{xml:true,pdfBase64:true}});
    if(!row)return error("Documento não encontrado.",404);
    const pdf=request.nextUrl.searchParams.get("format")==="pdf";
    if(pdf && row.pdfBase64) return new Response(new Uint8Array(Buffer.from(row.pdfBase64,"base64")),{headers:{...headers,"Content-Type":"application/octet-stream","Content-Disposition":"attachment; filename=entrada.pdf","X-Content-Type-Options":"nosniff"}});
    if(!pdf && row.xml) return new Response(row.xml,{headers:{...headers,"Content-Type":"application/octet-stream","Content-Disposition":"attachment; filename=entrada.xml","X-Content-Type-Options":"nosniff"}});
    return error("Anexo não encontrado.",404);
  }
  const page=Math.max(0,Math.min(10000,Math.floor(Number(request.nextUrl.searchParams.get("page"))||0)));
  const receipts=await prisma.goodsReceipt.findMany({orderBy:[{createdAt:"desc"},{id:"desc"}],skip:page*25,take:26,select:{
    id:true,docNumber:true,docType:true,series:true,supplierName:true,receivedDate:true,purchaseDate:true,totalCents:true,userName:true,discountCents:true,freightCents:true,packagingCents:true,otherCents:true,paymentTerms:true,notes:true,hasXml:true,hasPdf:true,items:true,payables:true,
  }});
  return NextResponse.json({receipts:receipts.slice(0,25),hasMore:receipts.length>25},{headers});
}

export async function POST(request:NextRequest) {
  const user=await requireAdmin();
  if(!user)return error("Acesso restrito.",403);
  const raw=await request.text();
  if(raw.length>5_500_000)return error("Documento ou solicitação muito grande.",413);
  let body:unknown;try{body=JSON.parse(raw);}catch{return error("Dados inválidos.");}
  try{
    if(body && typeof body==="object" && "previewXml" in body){
      if(typeof body.previewXml!=="string")return error("XML inválido.");
      return NextResponse.json({nfe:parseReceiptXml(body.previewXml)},{headers});
    }
    const prepared=prepareReceipt(body);
    const result=await prisma.$transaction(async tx=>{
      await assertUniqueReceipt(tx,prepared);
      return recordReceipt(tx,user,prepared);
    },{timeout:20000});
    return NextResponse.json({receipt:result},{status:201,headers});
  }catch(e){
    if(typeof e==="object"&&e!==null&&"code" in e){
      if(e.code==="P2002")return error("Nota fiscal ou romaneio já lançado. Confira o histórico.",409);
      console.error("Falha na entrada de mercadorias:",e);
      return error("Não foi possível concluir a entrada. O estoque não foi alterado; confira o histórico antes de repetir.",409);
    }
    if(e instanceof DuplicateReceiptError)return error(e.message,409);
    return error(e instanceof Error?e.message:"Não foi possível registrar a entrada.");
  }
}
