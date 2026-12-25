
import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { createSession } from "@/lib/auth";

const schema = z.object({
  name: z.string().trim().min(3, "Informe seu nome completo."),

  email: z.email("Informe um e-mail válido."),

  phone: z.string().optional().default(""),

  password: z
    .string()
    .min(8, "A senha deve ter no mínimo 8 caracteres.")
    .regex(/[A-Z]/, "A senha precisa de uma letra maiúscula.")
    .regex(/[a-z]/, "A senha precisa de uma letra minúscula.")
    .regex(/[0-9]/, "A senha precisa de um número.")
    .regex(
      /[^A-Za-z0-9]/,
      "A senha precisa de um caractere especial."
    ),

  acceptedTerms: z.literal(true),
});

export async function POST(request: NextRequest) {
  try {
    const result = schema.safeParse(await request.json());

    if (!result.success) {
      return NextResponse.json(
        {
          error:
            result.error.issues[0]?.message ||
            "Verifique os dados informados.",
        },
        { status: 400 }
      );
    }

    const data = result.data;
    const email = data.email.toLowerCase().trim();

    const existingUser = await prisma.user.findUnique({
      where: { email },
    });

    if (existingUser) {
      return NextResponse.json(
        { error: "Este e-mail já está cadastrado." },
        { status: 409 }
      );
    }

    const user = await prisma.user.create({
      data: {
        name: data.name,
        email,
        phone: data.phone,
        passwordHash: await bcrypt.hash(data.password, 12),
        acceptedTermsAt: new Date(),
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
      },
    });

    await createSession(user);

    return NextResponse.json({ user }, { status: 201 });
  } catch (error) {
    console.error("Erro no cadastro:", error);

    return NextResponse.json(
      { error: "Não foi possível criar a conta. Tente novamente." },
      { status: 500 }
    );
  }
}
