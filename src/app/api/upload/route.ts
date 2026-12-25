import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { imageExtension, mediaDirectory } from "@/lib/media-storage";
export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  if (!(await requireAdmin())) return NextResponse.json({ error: "Acesso restrito ao administrador." }, { status: 403 });
  try {
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File) || file.size < 12 || file.size > 5*1024*1024)
      return NextResponse.json({ error: "Selecione uma foto de até 5 MB." }, { status: 400 });
    const bytes = Buffer.from(await file.arrayBuffer());
    const ext = imageExtension(bytes);
    const mime = ext === "jpg" ? "image/jpeg" : "image/" + ext;
    if (!ext || file.type !== mime) return NextResponse.json({ error: "Use uma imagem real JPG, PNG ou WebP." }, { status: 400 });
    const directory = mediaDirectory();
    await mkdir(directory, {recursive:true});
    const filename = randomUUID() + "." + ext;
    await writeFile(path.join(directory,filename), bytes,{flag:"wx"});
    return NextResponse.json({url:"/uploads/"+filename});
  } catch { return NextResponse.json({error:"Não foi possível salvar a imagem."},{status:500}); }
}
