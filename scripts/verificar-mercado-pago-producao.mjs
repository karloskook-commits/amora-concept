// Read only. No checkout, order creation, payment, stock or database access.
const token = process.env.MERCADO_PAGO_LIVE_ACCESS_TOKEN?.trim();
if (!token || !/^APP_USR-[A-Za-z0-9_-]+$/.test(token)) {
  console.error("Informe o Access Token da aba Producao por variavel temporaria.");
  process.exit(1);
}
async function get(path) {
  const response = await fetch("https://api.mercadopago.com" + path, {
    method: "GET", redirect: "error", signal: AbortSignal.timeout(15000),
    headers: { Authorization: "Bearer " + token, Accept: "application/json" }
  });
  if (!response.ok) throw new Error("Consulta " + path + ": HTTP " + response.status);
  return response.json();
}
try {
  const user = await get("/users/me");
  if (user.site_id !== "MLB" || !/^\d+$/.test(String(user.id))) {
    throw new Error("Nao foi possivel confirmar a identidade de uma conta brasileira.");
  }
  const methods = await get("/v1/payment_methods");
  if (!Array.isArray(methods)) throw new Error("Resposta de meios de pagamento invalida.");
  const pix = methods.some(p => p.id === "pix" && p.status === "active");
  console.log("Conta brasileira: confirmada");
  console.log("ID do vendedor (nao e o Access Token): " + user.id);
  console.table(methods.map(p => ({ id: p.id, tipo: p.payment_type_id, status: p.status })));
  console.log("Pix ativo retornado pela API: " + (pix ? "SIM" : "NAO"));
  console.log("Somente consulta. Nenhum pedido ou cobranca foi criado.");
  console.log("Confirme que a credencial foi copiada da aba Producao; o prefixo sozinho nao garante o ambiente.");
  if (!pix) process.exitCode = 2;
} catch (err) {
  console.error("Verificacao nao concluida: " + (err instanceof Error && /^Consulta |^Nao foi|^Resposta/.test(err.message) ? err.message : "falha de conexao ou resposta"));
  process.exitCode = 1;
}
