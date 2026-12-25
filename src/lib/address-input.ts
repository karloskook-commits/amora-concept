import { z } from "zod";

export const states = [
  "AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT",
  "MS", "MG", "PA", "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO",
  "RR", "SC", "SP", "SE", "TO",
] as const;

export const addressInput = z.object({
  label: z.string().trim().min(1, "Informe um nome para o endereço.").max(60).default("Principal"),
  recipient: z.string().trim().min(2, "Informe o nome do destinatário.").max(160),
  phone: z.string().trim().regex(/^[\d()+.\s-]+$/, "Informe um telefone válido com DDD.")
    .transform(v => v.replace(/\D/g, ""))
    .transform(v => ((v.length === 12 || v.length === 13) && v.startsWith("55")) ? v.slice(2) : v)
    .refine(v => /^\d{10,11}$/.test(v), "Informe um telefone válido com DDD."),
  zipCode: z.string().trim().regex(/^\d{5}-?\d{3}$/, "Informe um CEP com 8 dígitos.")
    .transform(v => v.replace(/-/g, "")),
  street: z.string().trim().min(1, "Informe a rua ou avenida.").max(180),
  number: z.string().trim().min(1, "Informe o número ou S/N.").max(30),
  complement: z.string().trim().max(180).default(""),
  neighborhood: z.string().trim().min(1, "Informe o bairro.").max(120),
  city: z.string().trim().min(1, "Informe a cidade.").max(120),
  state: z.string().trim().toUpperCase().refine(
    v => states.some(uf => uf === v),
    "Selecione um estado válido."
  ),
  isPrimary: z.boolean().default(false),
});

export function formatAddressZip(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 8);
  return digits.length > 5 ? digits.slice(0, 5) + "-" + digits.slice(5) : digits;
}
