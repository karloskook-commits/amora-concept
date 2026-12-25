export const ORDER_STATUSES = [
  "AGUARDANDO_PAGAMENTO",
  "PAGAMENTO_APROVADO",
  "EM_PREPARACAO",
  "ENVIADO",
  "EM_TRANSITO",
  "ENTREGUE",
  "CANCELADO",
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const STATUS_LABEL: Record<string, string> = {
  AGUARDANDO_PAGAMENTO: "Aguardando pagamento",
  PAGAMENTO_APROVADO: "Pagamento aprovado",
  EM_PREPARACAO: "Em preparação",
  ENVIADO: "Enviado",
  EM_TRANSITO: "Em trânsito",
  ENTREGUE: "Entregue",
  CANCELADO: "Cancelado",
  PENDENTE: "Pendente",
  APROVADO: "Aprovado",
  RECUSADO: "Recusado",
  REEMBOLSADO: "Reembolsado",
  REVISAO: "Em revisão pela loja",
  EXPIRADO: "Expirado",
  DEBIT_CARD: "Cartão de débito",
  PREPAID_CARD: "Cartão pré-pago",
  PIX: "Pix",
  CREDIT_CARD: "Cartão de crédito",
  BOLETO: "Boleto bancário",
  FEMININO: "Feminino",
  MASCULINO: "Masculino",
  UNISSEX: "Unissex",
  PERCENT: "Percentual",
  FIXED: "Valor fixo",
  MELHOR_ENVIO: "Melhor Envio",
  TABELA_LOJA: "Tabela da loja",
};

export function labelOf(value: string) {
  return STATUS_LABEL[value] ?? value;
}

export function formatDate(value: Date | string) {
  return new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(new Date(value));
}

export function formatDay(value: Date | string) {
  return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit" }).format(new Date(value));
}

export function orderCode(number: number) {
  return `AM-${String(number).padStart(6, "0")}`;
}

export function addBusinessDays(start: Date, days: number) {
  const date = new Date(start);
  let left = Math.max(0, days);
  while (left > 0) {
    date.setDate(date.getDate() + 1);
    const day = date.getDay();
    if (day !== 0 && day !== 6) left -= 1;
  }
  return date;
}

export function deliveryWindow(minDays: number, maxDays: number) {
  const from = addBusinessDays(new Date(), minDays);
  const to = addBusinessDays(new Date(), maxDays);
  const fmt = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short" });
  return `${fmt.format(from)} a ${fmt.format(to)}`;
}
