import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import ProductDetail from "@/components/ProductDetail";
export default async function ProductPage({ params }: { params: Promise<{ slug: string }> }) { const { slug } = await params; const product = await prisma.product.findFirst({ where: { slug, active: true }, include: { category: true, images: { orderBy: { position: "asc" } }, variants: true } }); if (!product) notFound(); return <ProductDetail product={JSON.parse(JSON.stringify(product))}/>; }
