import { test } from "node:test";
import assert from "node:assert/strict";
import type { Prisma } from "@/generated/prisma/client";
import { ensurePrimary } from "./address-book";
type Row = { id: string; userId: string; isPrimary: boolean; createdAt: Date };
const row = (id: string, isPrimary: boolean, userId = "u1", day = 1): Row => ({id,userId,isPrimary,createdAt:new Date(2026,0,day)});
function fake(initial: Row[]) {
  let rows = initial.map(r=>({...r}));
  const tx = { address: {
    async findMany({where}:{where:{userId:string}}) {
      return rows.filter(r=>r.userId===where.userId).sort((a,b)=>Number(b.isPrimary)-Number(a.isPrimary)||a.createdAt.getTime()-b.createdAt.getTime()||a.id.localeCompare(b.id)).map(r=>({...r}));
    },
    async updateMany({where,data}:{where:{userId:string;isPrimary?:boolean;id?:string|{not:string}};data:{isPrimary:boolean}}) {
      rows = rows.map(r=> r.userId===where.userId && (where.isPrimary===undefined || r.isPrimary===where.isPrimary) &&
        (where.id===undefined || (typeof where.id==="string" ? r.id===where.id : r.id!==where.id.not)) ? {...r,isPrimary:data.isPrimary} : r);
      return {count:1};
    }
  }} as unknown as Prisma.TransactionClient;
  return {tx, rows:()=>rows,remove:(id:string)=>{rows=rows.filter(r=>r.id!==id);}};
}
test("primeiro endereço passa a ser principal", async()=>{
  const {tx}=fake([row("a",false)]);
  assert.equal((await ensurePrimary(tx,"u1"))[0].isPrimary,true);
});
test("troca principal sem alterar outra conta", async()=>{
  const f=fake([row("a",true),row("b",false),row("c",true,"u2")]);
  const result=await ensurePrimary(f.tx,"u1","b");
  assert.equal(result[0].id,"b"); assert.equal(result.filter(a=>a.isPrimary).length,1);
  assert.equal(f.rows().find(x=>x.id==="c")?.isPrimary,true);
});
test("depois de excluir o principal, o mais antigo restante é escolhido; vazio funciona", async()=>{
  const f=fake([row("a",true),row("c",false,"u1",3),row("b",false,"u1",2)]);
  f.remove("a");
  assert.equal((await ensurePrimary(f.tx,"u1"))[0].id,"b");
  f.remove("b"); f.remove("c");
  assert.deepEqual(await ensurePrimary(f.tx,"u1"),[]);
});
