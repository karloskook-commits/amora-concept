import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { currentUser } from "@/lib/auth";
export async function GET() {
  const user = await currentUser(); if (!user) return NextResponse.json({ error: "Entre na sua conta." }, { status: 401 });
  const favorites = await prisma.favorite.findMany({ where: { userId: user.id, product: { active: true } }, include: { product: { include: { images: true, category: true, variants: true } } }, orderBy: { createdAt: "desc" } });
  return NextResponse.json({ favorites });
}
export async function POST(request: NextRequest) {
  const user = await currentUser(); if (!user) return NextResponse.json({ error: "Entre na sua conta para salvar favoritos." }, { status: 401 });
  const { productId } = await request.json();
  if (typeof productId !== "string" || !(await prisma.product.findFirst({ where: { id: productId, active: true }, select: { id: true } }))) return NextResponse.json({ error: "Produto indisponível." }, { status: 404 });
  const favorite = await prisma.favorite.upsert({ where: { userId_productId: { userId: user.id, productId } }, update: {}, create: { userId: user.id, productId } });
  return NextResponse.json({ favorite });
}
export async function DELETE(request: NextRequest) {
  const user = await currentUser(); if (!user) return NextResponse.json({ error: "Entre na sua conta." }, { status: 401 });
  const productId = request.nextUrl.searchParams.get("productId"); if (!productId) return NextResponse.json({ error: "Produto não informado." }, { status: 400 });
  await prisma.favorite.deleteMany({ where: { userId: user.id, productId } }); return NextResponse.json({ ok: true });
}
