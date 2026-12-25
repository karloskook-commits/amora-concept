import "dotenv/config";
import { createPrismaClient } from "../src/lib/prisma-factory";
const prisma = createPrismaClient();
async function main() {
  const categories = [
    { name: "Scrubs", slug: "scrubs", gender: null },
    { name: "Moda fitness", slug: "fitness", gender: null },
    { name: "Acessórios", slug: "acessorios", gender: null },
  ];
  for (const category of categories) await prisma.category.upsert({ where: { slug: category.slug }, update: { name: category.name }, create: category });
  console.log("Categorias iniciais verificadas.");
}
main().catch(error => { console.error(error); process.exit(1); }).finally(() => prisma.$disconnect());
