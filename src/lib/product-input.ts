import { z } from "zod";
import { slugify } from "@/lib/slug";
import { CatalogError } from "./brand-codes";

const pricePattern = /^(?:\d+(?:[,.]\d{1,2})?|\d{1,3}(?:\.\d{3})+,\d{1,2})$/;
const price = z.string().trim().regex(pricePattern, "Informe um preço válido (ex.: 149,90).").transform((v) => {
  const normalized = v.includes(",") ? v.replace(/\./g, "").replace(",", ".") : v;
  return Math.round(Number(normalized) * 100);
}).refine((v) => Number.isSafeInteger(v) && v >= 0 && v <= 2147483647, "Preço fora do limite permitido.");

export const productInput = z.object({
  name: z.string().trim().min(2, "Informe o nome do produto.").max(200),
  description: z.string().max(10000).default(""),
  category: z.string().trim().min(1, "Informe a categoria.").max(100),
  gender: z.enum(["feminino", "masculino", "unissex"]),
  price,
  promoPrice: z.union([z.literal(""), price]).default("").transform((v) => v === "" ? null : v),
  sku: z.string().trim().max(100).default(""),
  brandId: z.string().trim().max(100).default(""),
  fabric: z.string().max(1000).default(""),
  care: z.string().max(1000).default(""),
  featured: z.boolean().default(false),
  weightGrams: z.number().int().min(1, "Informe o peso em gramas.").max(30000),
  heightCm: z.number().int().min(1, "Informe a altura em cm.").max(200),
  widthCm: z.number().int().min(1, "Informe a largura em cm.").max(200),
  lengthCm: z.number().int().min(1, "Informe o comprimento em cm.").max(200),
  images: z.array(z.string().regex(/^\/uploads\/[a-zA-Z0-9_-]+\.(?:jpg|jpeg|png|webp)$/i, "Imagem inválida.")).max(20).default([]),
  variants: z.array(z.object({
    size: z.string().trim().min(1, "Informe o tamanho.").max(50),
    color: z.string().trim().min(1, "Informe a cor.").max(100),
    colorHex: z.string().regex(/^#[0-9a-f]{6}$/i).default("#5A2A45"),
    stock: z.number().int("Informe uma quantidade inteira.").min(0, "O estoque não pode ser negativo.").max(2147483647),
  })).min(1, "Cadastre pelo menos uma variação.").max(200),
}).superRefine((data, ctx) => {
  if (data.promoPrice !== null && data.promoPrice >= data.price) {
    ctx.addIssue({ code: "custom", path: ["promoPrice"], message: "O preço promocional deve ser menor que o preço normal." });
  }
  const seen = new Set<string>();
  for (const v of data.variants) {
    const key = JSON.stringify([v.size.toLowerCase(), v.color.toLowerCase()]);
    if (seen.has(key)) {
      ctx.addIssue({ code: "custom", path: ["variants"], message: "Não repita a mesma combinação de tamanho e cor." });
      break;
    }
    seen.add(key);
  }
  if (!categorySlug(data.category)) ctx.addIssue({ code: "custom", path: ["category"], message: "Categoria inválida." });
});

export function categorySlug(name: string) {
  const lower = name.toLowerCase();
  return lower.includes("scrub") ? "scrubs" : lower.includes("fitness") ? "fitness" : slugify(name);
}

export function productError(error: unknown) {
  if (error instanceof CatalogError) return { error: error.message, status: 400 };
  if (typeof error === "object" && error !== null && "code" in error) {
    if (error.code === "P2002") return { error: "Já existe um produto com esse SKU ou uma variação repetida.", status: 409 };
    if (error.code === "P2025") return { error: "Produto não encontrado.", status: 404 };
  }
  console.error("Erro ao gerenciar produto:", error);
  return { error: "Não foi possível concluir a operação. Tente novamente.", status: 500 };
}
