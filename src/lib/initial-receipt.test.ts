import {test} from "node:test";
import assert from "node:assert/strict";
import { prepareInitialReceipt } from "./initial-receipt";
import { recordReceipt, assertUniqueReceipt } from "./goods-receipt";
import type { Prisma } from "@/generated/prisma/client";

const variants=[{size:"P",color:"Preto",stock:3},{size:"M",color:"Preto",stock:2},{size:"G",color:"Preto",stock:0}];
const header={docType:"NFE",docNumber:"999002",series:"1",supplierName:"Fornecedor teste",supplierDocument:"12345678000199",purchaseDate:"2026-12-26",receivedDate:"2026-12-26",discountCents:0,freightCents:2000,packagingCents:0,otherCents:0,installments:2,firstDue:"2027-01-26"};
test("cadastro sem documento só admite estoque zero",()=>{
  assert.throws(()=>prepareInitialReceipt(variants,8000,null),/entrada inicial/);
  assert.equal(prepareInitialReceipt(variants.map(v=>({...v,stock:0})),8000,null),null);
  assert.throws(()=>prepareInitialReceipt(variants.map(v=>({...v,stock:0})),8000,header),/quantidade/);
});
test("entrada inicial deriva uma única quantidade por variação do cadastro",()=>{
  const p=prepareInitialReceipt(variants,8000,{...header,lines:[{variantId:"arbitrary",quantity:999,unitCostCents:1}]})!;
  assert.deepEqual(p.d.lines.map(l=>[l.variantId,l.quantity,l.unitCostCents]),[["0",3,8000],["1",2,8000]]);
  assert.equal(p.total,42000);
  assert.deepEqual(p.costs,[25200,16800]);
});
test("entrada inicial rejeita documento inválido",()=>{
  assert.throws(()=>prepareInitialReceipt(variants,8000,{...header,supplierDocument:""}),/CPF ou CNPJ/);
  assert.throws(()=>prepareInitialReceipt(variants,8000,{...header,discountCents:50000}),/Totais/);
});
const key="1".repeat(44);
const xml=`<NFe><infNFe Id="NFe${key}"><ide><mod>55</mod><nNF>999002</nNF><serie>1</serie><dhEmi>2026-12-26T10:00:00-04:00</dhEmi></ide><emit><CNPJ>12345678000199</CNPJ><xNome>Fornecedor teste</xNome></emit><det><prod><cProd>P</cProd><xProd>Roupa P</xProd><qCom>3</qCom><vUnCom>80</vUnCom><vProd>240</vProd></prod></det><det><prod><cProd>M</cProd><xProd>Roupa M</xProd><qCom>2</qCom><vUnCom>90</vUnCom><vProd>180</vProd></prod></det><total><ICMSTot><vFrete>20</vFrete><vNF>440</vNF></ICMSTot></total></infNFe></NFe>`;
test("XML usa custo, quantidade e total de cada linha, não valores arbitrários do cadastro",()=>{
  const input={...header,xml,accessKey:key,xmlLinks:[{variantIndex:0,xmlIndex:0},{variantIndex:1,xmlIndex:1}]};
  const p=prepareInitialReceipt(variants,1,input)!;
  assert.equal(p.total,44000);
  assert.deepEqual(p.d.lines.map(l=>l.unitCostCents),[8000,9000]);
  assert.throws(()=>prepareInitialReceipt(variants,1,{...input,xmlLinks:[{variantIndex:0,xmlIndex:0}]}),/Vincule/);
  assert.throws(()=>prepareInitialReceipt(variants,1,{...input,xmlLinks:[{variantIndex:0,xmlIndex:1},{variantIndex:1,xmlIndex:0}]}),/Quantidade/);
});
test("gravação da entrada incrementa o estoque uma vez e cria parcelas; duplicidade é bloqueada",async()=>{
  const prepared=prepareInitialReceipt(variants,8000,header)!;
  const stock=new Map([["0",0],["1",0]]);
  const items:{stockBefore:number;stockAfter:number;averageCostCents:number}[]=[];
  let payableTotal=0, exists=false;
  const tx={
    goodsReceipt:{findFirst:async()=>exists?{id:"r"}:null,create:async()=>{exists=true;return {id:"r"};}},
    productVariant:{
      findUnique:async({where}:{where:{id:string}})=>({id:where.id,stock:stock.get(where.id),sku:"sku",size:"P",color:"Preto",product:{name:"Roupa",management:{purchaseCostCents:8000,extraCostCents:0}},receiptCost:null}),
      updateMany:async({where,data}:{where:{id:string;stock:number};data:{stock:{increment:number}}})=>{if(stock.get(where.id)!==where.stock)return {count:0};stock.set(where.id,where.stock+data.stock.increment);return {count:1};}
    },
    orderItem:{aggregate:async()=>({_sum:{quantity:0}})},
    variantStockCost:{upsert:async()=>({})},
    goodsReceiptItem:{create:async({data}:{data:typeof items[number]})=>{items.push(data);}},
    goodsReceiptPayable:{createMany:async({data}:{data:{amountCents:number}[]})=>{payableTotal=data.reduce((sum,v)=>sum+v.amountCents,0);}},
  } as unknown as Prisma.TransactionClient;
  await assertUniqueReceipt(tx,prepared);
  await recordReceipt(tx,{id:"u",name:"Admin"},prepared);
  assert.deepEqual([...stock.values()],[3,2]);
  assert.deepEqual(items.map(i=>[i.stockBefore,i.stockAfter,i.averageCostCents]),[[0,3,8400],[0,2,8400]]);
  assert.equal(payableTotal,42000);
  await assert.rejects(assertUniqueReceipt(tx,prepared),/já lançado/);
  assert.deepEqual([...stock.values()],[3,2]);
});
