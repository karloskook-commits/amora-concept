// Configuração inicial da loja. Confirme a área de atendimento antes de publicar.
export const storeShipping = {
  originZip: "69460064",
  pickupAddress: "Rua 2 de Dezembro, Tauá-Mirim, Coari - AM, CEP 69460-064",
  pickupMap: "https://maps.app.goo.gl/DSFLQfobriwiJ2GT8",
  localCity: "Coari",
  localState: "AM",
  freeNeighborhoods: ["Tauá-Mirim"],
  // Se a lista estiver vazia, outros bairros com CEP de rua identificado em Coari
  // recebem a tarifa abaixo. Preencha a lista para limitar a área de entrega.
  paidNeighborhoods: [] as string[],
  otherNeighborhoodFeeCents: 500,
  localDeliveryEstimateDays: 0, // 0 = prazo a combinar; não inventa um prazo
};
