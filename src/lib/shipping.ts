import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { storeShipping } from "@/lib/shipping-config";
import { cartHash, hash, localOption, normalizeName, normalizeStreetName, pickupOption, zipDigits, type PostalAddress, type QuoteOption } from "@/lib/shipping-core";

export const checkoutInput = z.object({
  mode: z.enum(["pickup", "delivery"]),
  addressId: z.string().min(1).max(100).nullable().default(null),
  items: z.array(z.object({
    variantId: z.string().min(1).max(100),
    quantity: z.number().int().min(1).max(100),
  })).min(1, "Sua sacola está vazia.").max(100),
}).superRefine((data, ctx) => {
  if (data.mode === "delivery" && !data.addressId) ctx.addIssue({ code: "custom", message: "Selecione um endereço de entrega.", path: ["addressId"] });
  if (new Set(data.items.map(i => i.variantId)).size !== data.items.length) ctx.addIssue({ code: "custom", message: "Há peças repetidas na sacola. Atualize a página.", path: ["items"] });
});
export type CheckoutInput = z.infer<typeof checkoutInput>;
export const orderInput = checkoutInput.and(z.object({ quoteToken: z.string().min(1).max(8192) }));

export function shippingConfigHash() {
  return hash([storeShipping, process.env.MELHOR_ENVIO_ENABLED === "true", process.env.MELHOR_ENVIO_SANDBOX !== "false", process.env.MELHOR_ENVIO_SERVICES || "1,2"]);
}
export async function loadCheckout(userId: string, data: CheckoutInput, db: Prisma.TransactionClient = prisma) {
  const address = data.mode === "delivery" ? await db.address.findFirst({
    where: { id: data.addressId!, userId },
  }) : null;
  if (data.mode === "delivery" && !address) throw new Error("Selecione um endereço cadastrado na sua conta.");
  const variants = await db.productVariant.findMany({
    where: { id: { in: data.items.map(i => i.variantId) } }, include: { product: true },
  });
  const orderLines = data.items.map(line => {
    const variant = variants.find(v => v.id === line.variantId);
    if (!variant || !variant.product.active || variant.stock < line.quantity)
      throw new Error(variant ? `Estoque insuficiente ou peça indisponível: ${variant.product.name}.` : "Uma peça não está mais disponível.");
    return { variantId: variant.id, productName: variant.product.name, size: variant.size,
      color: variant.color, sku: variant.sku, unitCents: variant.product.saleCents, quantity: line.quantity };
  });
  const shippingItems = orderLines.map(line => {
    const p = variants.find(v => v.id === line.variantId)!.product;
    return { variantId: line.variantId, quantity: line.quantity, unitCents: line.unitCents,
      weightGrams: p.weightGrams, heightCm: p.heightCm, widthCm: p.widthCm, lengthCm: p.lengthCm };
  });
  const subtotal = orderLines.reduce((sum, line) => sum + line.quantity * line.unitCents, 0);
  if (!Number.isSafeInteger(subtotal) || subtotal < 0 || subtotal > 2147000000) throw new Error("Valor da sacola fora do limite permitido.");
  return {
    address, orderLines, shippingItems, subtotal,
    identity: { userId, addressId: address?.id ?? null, addressHash: hash(address),
      cartHash: cartHash(shippingItems), configHash: shippingConfigHash() },
  };
}

async function verifyPostalAddress(address: NonNullable<Awaited<ReturnType<typeof loadCheckout>>["address"]>): Promise<PostalAddress> {
  const zip = zipDigits(address.zipCode);
  let data: unknown;
  try {
    const response = await fetch(`https://viacep.com.br/ws/${zip}/json/`, { cache: "no-store", signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error("Consulta indisponível");
    data = await response.json();
  } catch { throw new Error("Não foi possível consultar o CEP agora. Tente novamente ou escolha retirada na loja."); }
  const parsed = z.object({ cep: z.string(), localidade: z.string(), uf: z.string(), bairro: z.string(), logradouro: z.string() }).safeParse(data);
  if (!parsed.success) throw new Error("CEP não encontrado. Confira o endereço cadastrado.");
  const p = parsed.data;
  if (zipDigits(p.cep) !== zip || normalizeName(p.localidade) !== normalizeName(address.city) || p.uf !== address.state.toUpperCase())
    throw new Error("O CEP não corresponde à cidade ou ao estado do endereço. Cadastre o endereço correto.");
  if (p.bairro.trim() && normalizeName(p.bairro) !== normalizeName(address.neighborhood))
    throw new Error(`O bairro associado a este CEP é ${p.bairro}. Cadastre o endereço com esse bairro.`);
  if (p.logradouro.trim() && normalizeStreetName(p.logradouro) !== normalizeStreetName(address.street))
    throw new Error(`O logradouro associado a este CEP é ${p.logradouro}. Edite o endereço com esse nome.`);
  return p;
}

const moneyString = z.union([z.number(), z.string().regex(/^\d+(?:\.\d{1,2})?$/)]).transform(Number).refine(n => Number.isFinite(n) && n >= 0 && n <= 1000000);
const days = z.union([z.number().int(), z.string().regex(/^\d+$/).transform(Number)]).refine(n => n >= 0 && n <= 365);
const carrierResult = z.object({
  id: z.union([z.number().int(), z.string()]), name: z.string().min(1).max(100),
  company: z.object({ name: z.string().min(1).max(100) }),
  custom_price: moneyString,
  custom_delivery_time: days,
  custom_delivery_range: z.object({ min: days, max: days }).optional().nullable(),
  error: z.unknown().optional(),
});

async function carrierOptions(zip: string, items: Awaited<ReturnType<typeof loadCheckout>>["shippingItems"]): Promise<QuoteOption[]> {
  const token = process.env.MELHOR_ENVIO_TOKEN?.trim();
  const agent = process.env.MELHOR_ENVIO_USER_AGENT?.trim();
  if (process.env.MELHOR_ENVIO_ENABLED !== "true" || !token)
    throw new Error("Envio por transportadora ainda não está disponível. A loja está configurando essa opção.");
  if (!agent || agent.includes("seudominio.com.br") || !agent.includes("@"))
    throw new Error("A loja ainda precisa configurar o contato técnico da transportadora.");
  if (items.some(i => [i.weightGrams, i.heightCm, i.widthCm, i.lengthCm].some(v => !Number.isSafeInteger(v) || v <= 0)))
    throw new Error("Há produtos com medidas de envio inválidas. Avise a loja.");
  const sandbox = process.env.MELHOR_ENVIO_SANDBOX !== "false";
  const services = process.env.MELHOR_ENVIO_SERVICES || "1,2";
  if (!/^\d+(,\d+)*$/.test(services)) throw new Error("A loja precisa configurar os serviços de transporte.");
  const base = sandbox ? "https://sandbox.melhorenvio.com.br" : "https://melhorenvio.com.br";
  let response: Response;
  try {
    response = await fetch(base + "/api/v2/me/shipment/calculate", {
      method: "POST", cache: "no-store", signal: AbortSignal.timeout(12000), redirect: "error",
      headers: { "Accept": "application/json", "Content-Type": "application/json", "Authorization": `Bearer ${token}`, "User-Agent": agent },
      body: JSON.stringify({
        from: { postal_code: storeShipping.originZip }, to: { postal_code: zip },
        products: items.map(i => ({ id: i.variantId, width: i.widthCm, height: i.heightCm, length: i.lengthCm,
          weight: i.weightGrams / 1000, insurance_value: i.unitCents / 100, quantity: i.quantity })),
        options: { receipt: false, own_hand: false }, services,
      }),
    });
  } catch { throw new Error("Não foi possível consultar a transportadora agora. Tente novamente."); }
  if (!response.ok) throw new Error("A transportadora não retornou uma cotação válida. Tente novamente ou fale com a loja.");
  const raw: unknown = await response.json().catch(() => null);
  if (!Array.isArray(raw)) throw new Error("Nenhuma cotação válida retornada pela transportadora.");
  const options: QuoteOption[] = [];
  for (const value of raw) {
    const parsed = carrierResult.safeParse(value);
    if (!parsed.success || parsed.data.error) continue;
    const c = parsed.data;
    const id = String(c.id);
    if (!services.split(",").includes(id)) continue;
    const min = c.custom_delivery_range?.min ?? c.custom_delivery_time;
    const max = c.custom_delivery_range?.max ?? c.custom_delivery_time;
    if (min > max || options.some(option => option.serviceId === id)) continue;
    options.push({ provider: sandbox ? "MELHOR_ENVIO_TESTE" : "MELHOR_ENVIO", serviceId: id,
      serviceName: `${c.company.name} — ${c.name}`, priceCents: Math.round(c.custom_price * 100), minDays: min, maxDays: max });
  }
  if (!options.length) throw new Error("Nenhum serviço de transporte disponível para este CEP e estas peças.");
  return options.sort((a, b) => a.priceCents - b.priceCents);
}

export async function shippingOptions(data: CheckoutInput, checkout: Awaited<ReturnType<typeof loadCheckout>>) {
  if (data.mode === "pickup") return [pickupOption()];
  if (!checkout.address) throw new Error("Selecione um endereço de entrega.");
  const postal = await verifyPostalAddress(checkout.address);
  const local = localOption(postal);
  if (local) return [local];
  if (normalizeName(postal.localidade) === normalizeName(storeShipping.localCity) && postal.uf === storeShipping.localState)
    throw new Error("O endereço não está na área de entrega local confirmada. Consulte a loja ou escolha retirada.");
  return carrierOptions(zipDigits(postal.cep), checkout.shippingItems);
}
