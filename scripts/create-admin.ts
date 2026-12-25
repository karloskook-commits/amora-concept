import "dotenv/config";
import { createPrismaClient } from "../src/lib/prisma-factory";
import bcrypt from "bcryptjs";
import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
const prisma = createPrismaClient();
async function main() {
  const rl = createInterface({ input, output });
  try {
    console.log("\n=== Criar administrador da Amora Concept ===\n");
    const name = (await rl.question("Nome: ")).trim();
    const email = (await rl.question("E-mail: ")).trim().toLowerCase();
    const password = await rl.question("Senha (mínimo 8 caracteres): ");
    const phone = (await rl.question("Telefone (opcional): ")).trim();
    if (name.length < 3 || !email.includes("@") || password.length < 8) throw new Error("Nome, e-mail ou senha inválidos.");
    const passwordHash = await bcrypt.hash(password, 12);
    const user = await prisma.user.upsert({ where: { email }, update: { name, passwordHash, phone, role: "ADMIN", active: true }, create: { name, email, passwordHash, phone, role: "ADMIN" } });
    console.log(`\nAdministrador ${user.email} criado/atualizado com sucesso.`);
  } finally { rl.close(); }
}
main().catch(error => { console.error("Não foi possível criar o administrador:", error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
