import { NextRequest, NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { z } from "zod";
import { zipDigits } from "@/lib/shipping-core";

export async function GET(_request: NextRequest, { params }: { params: Promise<{ cep: string }> }) {
  const user = await currentUser();
  if (!user?.active) return NextResponse.json({ error: "Entre na sua conta." }, { status: 401 });
  const { cep } = await params;
  let zip: string;
  try { zip = zipDigits(cep); } catch { return NextResponse.json({ error: "Informe um CEP com 8 dígitos." }, { status: 400 }); }
  try {
    const r = await fetch(`https://viacep.com.br/ws/${zip}/json/`, { cache: "no-store", signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error("Consulta indisponível.");
    const result = z.object({ cep: z.string(), logradouro: z.string(), bairro: z.string(), localidade: z.string(), uf: z.string() }).safeParse(await r.json());
    if (!result.success) return NextResponse.json({ error: "CEP não encontrado. Confira os números." }, { status: 404 });
    const data = result.data;
    return NextResponse.json({ street: data.logradouro, neighborhood: data.bairro, city: data.localidade, state: data.uf });
  } catch { return NextResponse.json({ error: "Não foi possível consultar o CEP. Tente novamente ou preencha o endereço manualmente." }, { status: 503 }); }
}
