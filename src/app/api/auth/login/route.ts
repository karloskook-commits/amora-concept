import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { createSession } from "@/lib/auth";
export async function POST(request: NextRequest) {
  try {
    const data = z.object({ email: z.email(), password: z.string().min(1) }).parse(await request.json());
    const user = await prisma.user.findUnique({ where: { email: data.email.toLowerCase().trim() } });
    if (!user || !user.active || !(await bcrypt.compare(data.password, user.passwordHash))) return NextResponse.json({ error: "E-mail ou senha incorretos." }, { status: 401 });
    await createSession(user);
    return NextResponse.json({ user: { id: user.id, name: user.name, email: user.email, role: user.role } });
  } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "Não foi possível entrar." }, { status: 400 }); }
}
