import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { categorySlug, productInput, productError } from "@/lib/product-input";
import { variantBarcode } from "@/lib/catalog-barcode";
import { CatalogError, reserveProductSku } from "@/lib/brand-codes";

import { stockSnapshotInput, sameStockSnapshot } from "@/lib/stock-edit";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: NextRequest, { params }: Context) {
  if (!(await requireAdmin())) return NextResponse.json({ error: "Acesso restrito ao administrador." }, { status: 403 });
  const { id } = await params;
  const body = await request.json().catch(() => null);
  const result = productInput.safeParse(body);
  const expected = stockSnapshotInput.safeParse(body);
  if (!expected.success) return NextResponse.json({error:"Atualize a página antes de editar o estoque."}, {status:409});
  if (!result.success) return NextResponse.json({ error: result.error.issues[0]?.message || "Dados inválidos." }, { status: 400 });
  const data = result.data;
  try {
    const product = await prisma.$transaction(async (tx) => {
      const current = await tx.product.findFirst({ where: { id }, include: { variants: true } });
      if (!current) return null;
      if (!sameStockSnapshot(expected.data.expectedStock, current.variants)) return { staleStock: true as const };
      const brandId = current.brandId || data.brandId || null;
      if (current.brandId && data.brandId && current.brandId !== data.brandId)
        throw new CatalogError("A marca já vinculada a este produto não pode ser trocada.");
      const brand = brandId ? await tx.brand.findUnique({ where: { id: brandId } }) : null;
      if (brandId && !brand) throw new CatalogError("Marca não encontrada.");
      // Preserve IDs and SKUs of unchanged size/color pairs, including their order references.
      const samePair = (a: { size: string; color: string }, b: { size: string; color: string }) =>
        a.size === b.size && a.color === b.color;
      const removed = current.variants.filter(v => !data.variants.some(next => samePair(v, next)));
      if(removed.some(v=>v.stock>0)||data.variants.some(v=>{
        const old=current.variants.find(x=>samePair(x,v));
        return v.stock!==(old?.stock??0);
      })) return { stockChange: true as const };
      const removedIds = removed.map(v=>v.id);
      if (removedIds.length) {
        if (await tx.goodsReceiptItem.count({where:{variantId:{in:removedIds}}})) return { receiptHistory: true as const };
        const openOrders = await tx.orderItem.count({
          where: { variantId: { in: removedIds }, order: { status: { notIn: ["CANCELADO", "ENTREGUE", "TESTE"] } } },
        });
        if (openOrders) return { blocked: true as const };
        await tx.productVariant.deleteMany({ where: { productId: id, id: { in: removedIds } } });
      }
      const sku = await reserveProductSku(tx, id, brand, data.sku, current.sku);
      const category = await tx.category.upsert({
        where: { slug: categorySlug(data.category) },
        update: {},
        create: { name: data.category, slug: categorySlug(data.category), gender: data.gender },
      });
      for (const v of data.variants) {
        const existing = current.variants.find(old => samePair(old, v));
        if (existing) {
          await tx.productVariant.update({ where: { id: existing.id }, data: { colorHex: v.colorHex, barcode: variantBarcode(v.barcode, existing.barcode),
            priceOverrideCents: v.priceOverrideCents, netWeightGrams: v.netWeightGrams, grossWeightGrams: v.grossWeightGrams,
            packageHeightCm: v.packageHeightCm, packageWidthCm: v.packageWidthCm, packageLengthCm: v.packageLengthCm } });
        } else {
          await tx.productVariant.create({ data: { productId: id, ...v, stock:0, barcode: variantBarcode(v.barcode), sku: `${sku}-${randomUUID()}` } });
        }
      }
      return tx.product.update({
        where: { id },
        data: {
          name: data.name, description: data.description, categoryId: category.id, gender: data.gender,
          priceCents: data.price, promoCents: data.promoPrice, saleCents: data.promoPrice ?? data.price,
          sku, brandId, fabric: data.fabric, care: data.care, featured: data.featured,
          active: data.publishOnline,
          management: { upsert: { create: data.management, update: data.management } },
          weightGrams: data.weightGrams, heightCm: data.heightCm, widthCm: data.widthCm, lengthCm: data.lengthCm,
          images: { deleteMany: {}, create: data.images.map((url, position) => ({ url, alt: data.name, position })) },
        },
        include: { category: true, brand: { select: { id: true, name: true, prefix: true } }, images: { orderBy: { position: "asc" } }, variants: true, management: true },
      });
    });
    if (!product) return NextResponse.json({ error: "Produto não encontrado." }, { status: 404 });
    if ("staleStock" in product) return NextResponse.json({ error: "O estoque mudou desde que você abriu a edição. Cancele a edição, atualize a página e confira o estoque disponível antes de salvar novamente." }, { status: 409 });
    if ("stockChange" in product) return NextResponse.json({error:"O estoque não pode ser alterado pelo cadastro. Utilize Entrada e reposição. Variações com saldo devem ser preservadas."},{status:409});
    if ("receiptHistory" in product) return NextResponse.json({error:"Variações com histórico de compras não podem ser removidas ou renomeadas. Preserve o cadastro."},{status:409});
    if ("blocked" in product) return NextResponse.json({ error: "Uma variação removida está vinculada a um pedido em andamento. Conclua ou cancele esse pedido antes de removê-la." }, { status: 409 });
    return NextResponse.json({ product });
  } catch (error) {
    const result = productError(error);
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
}

export async function DELETE(_request: NextRequest, { params }: Context) {
  if (!(await requireAdmin())) return NextResponse.json({ error: "Acesso restrito ao administrador." }, { status: 403 });
  const { id } = await params;
  try {
    const result = await prisma.$transaction(async (tx) => {
      const product = await tx.product.findFirst({ where: { id } });
      if (!product) return "missing";
      if (await tx.goodsReceiptItem.count({where:{variant:{productId:id}}})) return "receiptHistory";
      const openOrders = await tx.orderItem.count({
        where: { variant: { productId: id }, order: { status: { notIn: ["CANCELADO", "ENTREGUE", "TESTE"] } } },
      });
      if (openOrders) return "blocked";
      // Schema: ProductVariant/CartItem/Favorite/ProductImage cascade; OrderItem.variantId is SetNull.
      // Historical order fields (productName, size, color, sku, unitCents, quantity) survive.
      await tx.product.delete({ where: { id } });
      return "deleted";
    });
    if (result === "missing") return NextResponse.json({ error: "Produto não encontrado." }, { status: 404 });
    if (result === "receiptHistory") return NextResponse.json({error:"Este produto possui histórico de entradas e não pode ser apagado. Desmarque sua disponibilidade se necessário."},{status:409});
    if (result === "blocked") return NextResponse.json({ error: "Este produto possui pedidos em andamento. Conclua ou cancele esses pedidos antes de apagá-lo." }, { status: 409 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    const result = productError(error);
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
}
