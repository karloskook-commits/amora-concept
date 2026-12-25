export function onlyDigits(value: string) {
  return value.replace(/\D/g, "");
}

export function isValidCpf(value: string) {
  const cpf = onlyDigits(value);
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;
  const digit = (length: number) => {
    let sum = 0;
    for (let i = 0; i < length; i += 1) sum += Number(cpf[i]) * (length + 1 - i);
    const mod = (sum * 10) % 11;
    return mod === 10 ? 0 : mod;
  };
  return digit(9) === Number(cpf[9]) && digit(10) === Number(cpf[10]);
}

export function formatCpf(value: string) {
  const cpf = onlyDigits(value).slice(0, 11);
  return cpf
    .replace(/(\d{3})(\d)/, "$1.$2")
    .replace(/(\d{3})(\d)/, "$1.$2")
    .replace(/(\d{3})(\d{1,2})$/, "$1-$2");
}

export function formatZip(value: string) {
  const zip = onlyDigits(value).slice(0, 8);
  return zip.replace(/(\d{5})(\d{1,3})$/, "$1-$2");
}

export function formatPhone(value: string) {
  const phone = onlyDigits(value).slice(0, 11);
  if (phone.length <= 10) return phone.replace(/(\d{2})(\d{4})(\d{0,4})/, "($1) $2-$3").trim();
  return phone.replace(/(\d{2})(\d{5})(\d{0,4})/, "($1) $2-$3").trim();
}
