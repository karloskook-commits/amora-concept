import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { slugify } from "@/lib/slug";
import { categorySlug, productInput, productError } from "@/lib/product-input";
import { CatalogError, reserveProductSku } from "@/lib/brand-codes";

export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams.get("q") || "";
  const category = request.nextUrl.searchParams.get("categoria");
  const gender = request.nextUrl.searchParams.get("genero");
  const products = await prisma.product.findMany({
    where: {
      active: true,
      AND: [
        { OR: [{ name: { contains: q } }, { description: { contains: q } }] },
        ...(category ? [{ category: { slug: category } }] : []),
        ...(gender && gender !== "todos" ? [{ gender }] : []),
      ],
    },
    include: { category: true, brand: { select: { id: true, name: true, prefix: true } }, images: { orderBy: { position: "asc" } }, variants: true },
    orderBy: [{ featured: "desc" }, { createdAt: "desc" }],
  });
  return NextResponse.json({ products }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest) {
  if (!(await requireAdmin())) return NextResponse.json({ error: "Acesso restrito ao administrador." }, { status: 403 });
  const result = productInput.safeParse(await request.json().catch(() => null));
  if (!result.success) return NextResponse.json({ error: result.error.issues[0]?.message || "Dados inválidos." }, { status: 400 });
  const data = result.data;
  try {
    const product = await prisma.$transaction(async (tx) => {
      const category = await tx.category.upsert({
        where: { slug: categorySlug(data.category) },
        update: {},
        create: { name: data.category, slug: categorySlug(data.category), gender: data.gender },
      });
      const brand = data.brandId ? await tx.brand.findUnique({ where: { id: data.brandId } }) : null;
      if (!brand) throw new CatalogError("Selecione ou cadastre a marca do produto.");
      const id = randomUUID();
      const sku = await reserveProductSku(tx, id, brand, data.sku);
      return tx.product.create({
        data: {
          id, brandId: brand.id,
          name: data.name,
          slug: `${slugify(data.name) || "produto"}-${randomUUID()}`,
          description: data.description,
          categoryId: category.id,
          gender: data.gender,
          priceCents: data.price,
          promoCents: data.promoPrice,
          saleCents: data.promoPrice ?? data.price,
          sku,
          fabric: data.fabric,
          care: data.care,
          featured: data.featured,
          weightGrams: data.weightGrams, heightCm: data.heightCm, widthCm: data.widthCm, lengthCm: data.lengthCm,
          images: { create: data.images.map((url, position) => ({ url, alt: data.name, position })) },
          variants: { create: data.variants.map((v) => ({ ...v, sku: `${sku}-${randomUUID()}` })) },
        },
        include: { category: true, brand: { select: { id: true, name: true, prefix: true } }, images: { orderBy: { position: "asc" } }, variants: true },
      });
    });
    return NextResponse.json({ product }, { status: 201 });
  } catch (error) {
    const result = productError(error);
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
}
