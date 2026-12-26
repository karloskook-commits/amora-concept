import test from "node:test";
import assert from "node:assert/strict";
import {allocateCents, receiptCosts, movingAverage, documentIdentity, validDate, addReceiptMonths, parseReceiptMoney} from "./receipt-math";
import {parseReceiptXml} from "./receipt-nfe";

test("exemplo do PDF: 6 peças existentes + 14 recebidas = 20",()=>{
  const before=[3,2,0,1], received=[5,4,3,2];
  assert.deepEqual(before.map((v,i)=>v+received[i]),[8,6,3,3]);
  assert.equal(before.reduce((a,b)=>a+b)+received.reduce((a,b)=>a+b),20);
});
test("rateio preserva exatamente os centavos e o total",()=>{
  assert.deepEqual(allocateCents(100,[1,1,1]),[34,33,33]);
  const result=receiptCosts([1000,2000,3000],[1,2,3],333,444);
  assert.equal(result.reduce((a,b)=>a+b),6111);
  assert.throws(()=>receiptCosts([100],[1],101,0));
});
test("custo médio e custo em centavos",()=>{
  assert.equal(movingAverage(6,8000,14,140000),9400);
  assert.equal(movingAverage(0,0,3,100),33);
  assert.equal(parseReceiptMoney("1.234,56"),123456);
  assert.throws(()=>parseReceiptMoney("1,234"));
});
test("identidade normalizada e datas de vencimento",()=>{
  assert.equal(documentIdentity("NFE","Loja","123","01","000123"),documentIdentity("NFE","Outra","123","1","123"));
  assert.equal(validDate("2026-02-29"),false);
  assert.equal(addReceiptMonths("2026-01-31",1),"2026-02-28");
});
const key="1".repeat(44);
const xml=`<nfeProc><NFe><infNFe Id="NFe${key}"><ide><mod>55</mod><nNF>12</nNF><serie>1</serie><dhEmi>2026-12-26T10:00:00-04:00</dhEmi></ide><emit><CNPJ>12345678000199</CNPJ><xNome>Fornecedor teste</xNome></emit><det nItem="1"><prod><cProd>001</cProd><cEAN>SEM GTIN</cEAN><xProd>Roupa</xProd><qCom>3.0000</qCom><vUnCom>10.333333</vUnCom><vProd>31.00</vProd></prod></det><total><ICMSTot><vDesc>1.00</vDesc><vFrete>2.00</vFrete><vNF>33.00</vNF></ICMSTot></total></infNFe></NFe><protNFe><infProt><chNFe>${key}</chNFe></infProt></protNFe></nfeProc>`;
test("XML preserva referência, quantidade e total de linha",()=>{
  const n=parseReceiptXml(xml);
  assert.equal(n.key,key);assert.equal(n.totalCents,3300);assert.equal(n.otherCents,100);assert.equal(n.lines[0].code,"001");assert.equal(n.lines[0].qty,3);assert.equal(n.lines[0].grossCents,3100);
});
test("XML rejeita DTD, frações, modelo incorreto e documento malformado",()=>{
  for(const x of ["<!DOCTYPE foo>"+xml,xml.replace("3.0000","3.1"),xml.replace("<mod>55","<mod>65"),"<NFe>"])assert.throws(()=>parseReceiptXml(x));
});
