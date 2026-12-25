export function appUrl() {
  return (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
}

export function mercadoPagoConfigured() {
  return Boolean(process.env.MERCADO_PAGO_ACCESS_TOKEN);
}

export function melhorEnvioConfigured() {
  return Boolean(process.env.MELHOR_ENVIO_TOKEN);
}

export function smtpConfigured() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_FROM);
}

export function integrationStatus() {
  return {
    mercadoPago: mercadoPagoConfigured(),
    melhorEnvio: melhorEnvioConfigured(),
    smtp: smtpConfigured(),
    originZipRequired: true,
  };
}
