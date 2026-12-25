const labels: Record<string,string> = {
  TESTE_PENDENTE: "Aguardando pagamento de teste",
  TESTE_APROVADO: "Pagamento de teste aprovado",
  TESTE_VALOR_DIVERGENTE: "Valor divergente — confira a simulação",
  TESTE_FAILED: "Pagamento de teste recusado",
  TESTE_CANCELED: "Teste cancelado",
  TESTE_EXPIRED: "Teste expirado",
  TESTE_REFUNDED: "Teste reembolsado",
  TESTE_CHARGED_BACK: "Contestação de teste",
};
export function paymentTestLabel(value: string) { return labels[value] || "Resultado de teste não reconhecido"; }
