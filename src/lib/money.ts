export function money(cents: number) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);
}
export function toCents(value: string | number) {
  const normalized = String(value).trim().replace(/\./g, "").replace(",", ".");
  const amount = Number(normalized);
  if (!Number.isFinite(amount) || amount < 0) throw new Error("Informe um preço válido.");
  return Math.round(amount * 100);
}

export const formatBRL = money;
