export const LIMIT = 2147483647;
export function parseReceiptMoney(value: string): number {
  const v = value.trim();
  if (!/^(?:\d+(?:[,.]\d{1,2})?|\d{1,3}(?:\.\d{3})+,\d{1,2})$/.test(v)) throw new Error("Informe um valor monetário válido.");
  const cents = Math.round(Number(v.includes(",") ? v.replace(/\./g, "").replace(",", ".") : v) * 100);
  if (!Number.isSafeInteger(cents) || cents < 0 || cents > LIMIT) throw new Error("Valor fora do limite.");
  return cents;
}
export function allocateCents(amount: number, weights: number[]): number[] {
  const denominator = weights.reduce((a,b) => a + BigInt(b), BigInt(0));
  if (amount === 0) return weights.map(() => 0);
  if (denominator <= BigInt(0)) throw new Error("Não foi possível ratear o valor.");
  const result = weights.map((w,i) => { const n = BigInt(amount) * BigInt(w); return {i, floor:Number(n/denominator), rem:n%denominator}; });
  let remaining = amount - result.reduce((n,r) => n+r.floor,0);
  for (const r of [...result].sort((a,b)=>a.rem===b.rem?a.i-b.i:a.rem>b.rem?-1:1)) if (remaining-- > 0) r.floor++;
  return result.map(r => r.floor);
}
export function receiptCosts(gross: number[], quantities: number[], discount: number, expenses: number) {
  const subtotal = gross.reduce((a,b)=>a+b,0);
  if (![...gross,...quantities,discount,expenses].every(n=>Number.isSafeInteger(n)&&n>=0) || subtotal > LIMIT || discount>subtotal || subtotal-discount+expenses>LIMIT) throw new Error("Totais da entrada inválidos.");
  const extras = allocateCents(expenses, subtotal ? gross : quantities);
  const discounts = allocateCents(discount, gross);
  return gross.map((g,i)=>g+extras[i]-discounts[i]);
}
export function movingAverage(oldQty:number, oldAvg:number, addedQty:number, totalCost:number) {
  const qty = BigInt(oldQty)+BigInt(addedQty);
  if (qty <= BigInt(0)) throw new Error("Quantidade inválida.");
  return Number((BigInt(oldQty)*BigInt(oldAvg)+BigInt(totalCost)+qty/BigInt(2))/qty);
}
export function documentIdentity(type:string, supplier:string, document:string, series:string, number:string) {
  const norm = (v:string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toUpperCase().trim().replace(/\s+/g," ");
  const code = (v:string) => norm(v).replace(/^0+(?=\d+$)/,"");
  return JSON.stringify([type, document || norm(supplier), code(series), code(number)]);
}
export function validDate(v:string) {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const date = new Date(v+"T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10)===v;
}
export function addReceiptMonths(date:string, months:number) {
  const [y,m,d]=date.split("-").map(Number);
  const first=new Date(Date.UTC(y,m-1+months,1));
  first.setUTCDate(Math.min(d,new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+1,0)).getUTCDate()));
  return first.toISOString().slice(0,10);
}
