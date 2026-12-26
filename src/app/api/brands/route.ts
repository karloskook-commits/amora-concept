import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { registerBrand, CatalogError } from "@/lib/brand-codes";

const headers = { "Cache-Control": "no-store" };
export async function GET() {
  if (!(await requireAdmin())) return NextResponse.json({ error: "Acesso restrito." }, { status: 403, headers });
  const brands = await prisma.brand.findMany({ orderBy: { name: "asc" } });
  return NextResponse.json({ brands }, { headers });
}

export async function POST(request: NextRequest) {
  if (!(await requireAdmin())) return NextResponse.json({ error: "Acesso restrito." }, { status: 403, headers });
  const result = z.object({ name: z.string().trim().min(2).max(80) }).safeParse(await request.json().catch(() => null));
  if (!result.success) return NextResponse.json({ error: "Informe o nome da marca (2 a 80 caracteres)." }, { status: 400, headers });
  try {
    const brand = await prisma.$transaction(tx => registerBrand(tx, result.data.name));
    return NextResponse.json({ brand }, { headers });
  } catch (e) {
    if (e instanceof CatalogError) return NextResponse.json({ error: e.message }, { status: 400, headers });
    console.error("Falha ao cadastrar marca:", e);
    return NextResponse.json({ error: "Não foi possível cadastrar a marca. Atualize e tente novamente." }, { status: 409, headers });
  }
}
