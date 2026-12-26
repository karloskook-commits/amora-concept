import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { slugify } from "@/lib/slug";
import { categorySlug, productInput, productError } from "@/lib/product-input";
import { variantBarcode } from "@/lib/catalog-barcode";
import { CatalogError, reserveProductSku } from "@/lib/brand-codes";
import { prepareInitialReceipt } from "@/lib/initial-receipt";
import { assertUniqueReceipt, recordReceipt, ReceiptError, DuplicateReceiptError } from "@/lib/goods-receipt";

export async function GET(request: NextRequest) {
  const management = request.nextUrl.searchParams.get("gestao") === "1";
  if (management && !(await requireAdmin())) return NextResponse.json({ error: "Acesso restrito ao administrador." }, { status: 403, headers: { "Cache-Control": "private, no-store" } });
  const q = request.nextUrl.searchParams.get("q") || "";
  const category = request.nextUrl.searchParams.get("categoria");
  const gender = request.nextUrl.searchParams.get("genero");
  const products = await prisma.product.findMany({
    where: {
      ...(management ? {} : { active: true }),
      AND: [
        { OR: [{ name: { contains: q } }, { description: { contains: q } }] },
        ...(category ? [{ category: { slug: category } }] : []),
        ...(gender && gender !== "todos" ? [{ gender }] : []),
      ],
    },
    include: { category: true, brand: { select: { id: true, name: true, prefix: true } }, images: { orderBy: { position: "asc" } }, variants: true, ...(management ? { management: true } : {}) },
    orderBy: [{ featured: "desc" }, { createdAt: "desc" }],
  });
  return NextResponse.json({ products }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: NextRequest) {
  const user = await requireAdmin();
  if (!user) return NextResponse.json({ error: "Acesso restrito ao administrador." }, { status: 403 });
  const raw = await request.text();
  if(raw.length>6_000_000)return NextResponse.json({error:"Solicitação muito grande."},{status:413});
  let body: unknown;
  try { body=JSON.parse(raw); } catch { return NextResponse.json({error:"Dados inválidos."},{status:400}); }
  const result = productInput.safeParse(body);
  if (!result.success) return NextResponse.json({ error: result.error.issues[0]?.message || "Dados inválidos." }, { status: 400 });
  const data = result.data;
  try {
    const initial = prepareInitialReceipt(data.variants,data.management.purchaseCostCents,(body as {initialReceipt?:unknown}).initialReceipt);
    const product = await prisma.$transaction(async (tx) => {
      if(initial)await assertUniqueReceipt(tx,initial);
      const referenceCost = initial ? Math.round(initial.gross.reduce((a,b)=>a+b,0)/initial.d.lines.reduce((a,l)=>a+l.quantity,0)) : data.management.purchaseCostCents;
      const category = await tx.category.upsert({
        where: { slug: categorySlug(data.category) },
        update: {},
        create: { name: data.category, slug: categorySlug(data.category), gender: data.gender },
      });
      const brand = data.brandId ? await tx.brand.findUnique({ where: { id: data.brandId } }) : null;
      if (!brand) throw new CatalogError("Selecione ou cadastre a marca do produto.");
      const id = randomUUID();
      const sku = await reserveProductSku(tx, id, brand, data.sku);
      const created = await tx.product.create({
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
          active: data.publishOnline,
          featured: data.featured,
          management: { create: initial ? {...data.management, supplierName:initial.d.supplierName, purchaseCostCents:referenceCost, extraCostCents:0} : data.management },
          weightGrams: data.weightGrams, heightCm: data.heightCm, widthCm: data.widthCm, lengthCm: data.lengthCm,
          images: { create: data.images.map((url, position) => ({ url, alt: data.name, position })) },
          variants: { create: data.variants.map((v) => ({ ...v, stock:0, barcode: variantBarcode(v.barcode), sku: `${sku}-${randomUUID()}` })) },
        },
        include: { category: true, brand: { select: { id: true, name: true, prefix: true } }, images: { orderBy: { position: "asc" } }, variants: true, management: true },
      });
      if(!initial)return created;
      const lines=initial.d.lines.map(line=>{
        const source=data.variants[Number(line.variantId)];
        const variant=created.variants.find(v=>v.size===source.size&&v.color===source.color);
        if(!variant)throw new ReceiptError("Não foi possível vincular uma variação.");
        return {...line,variantId:variant.id};
      });
      await recordReceipt(tx,user,{...initial,d:{...initial.d,lines}});
      return tx.product.findUniqueOrThrow({where:{id},include:{category:true,brand:{select:{id:true,name:true,prefix:true}},images:{orderBy:{position:"asc"}},variants:true,management:true}});
    },{timeout:20000});
    return NextResponse.json({ product, initialReceipt:!!initial }, { status: 201 });
  } catch (error) {
    if(error instanceof ReceiptError)return NextResponse.json({error:error.message},{status:error instanceof DuplicateReceiptError?409:400});
    const result = productError(error);
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
}
