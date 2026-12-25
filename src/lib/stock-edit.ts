import { z } from "zod";
export const stockSnapshotInput = z.object({
  expectedStock: z.array(z.object({ id: z.string().min(1), stock: z.number().int().min(0) })).max(200),
});
type StockLine = {id:string;stock:number};
export function sameStockSnapshot(expected: StockLine[], current: StockLine[]) {
  if (expected.length !== current.length) return false;
  const map = new Map(expected.map(v=>[v.id,v.stock]));
  return map.size === expected.length && current.every(v=>map.get(v.id)===v.stock);
}
