import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { slugify } from "@/lib/slug";
import { categorySlug, productInput, productError } from "@/lib/product-input";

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
    include: { category: true, images: { orderBy: { position: "asc" } }, variants: true },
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
      const sku = data.sku || `AM-${randomUUID()}`;
      return tx.product.create({
        data: {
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
        include: { category: true, images: { orderBy: { position: "asc" } }, variants: true },
      });
    });
    return NextResponse.json({ product }, { status: 201 });
  } catch (error) {
    const result = productError(error);
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
}
