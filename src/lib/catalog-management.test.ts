import { test } from "node:test";
import assert from "node:assert/strict";
import { managementInput, productInput } from "./product-input";
import { variantBarcode } from "./catalog-barcode";

const management = { purchaseCostCents: "80,90", extraCostCents: "2,10", commissionBps: "12,50", availablePhysical: true };
const product = { management, publishOnline: false, name: "Roupa teste", category: "Roupas", gender: "feminino", price: "150,00", weightGrams: 300, heightCm: 4, widthCm: 25, lengthCm: 30, variants: [{ size: "P", color: "Preto", stock: 0 }] };

test("custos em centavos e comissão em centésimos de percentual", () => {
  const m = managementInput.parse(management);
  assert.equal(m.purchaseCostCents, 8090);
  assert.equal(m.extraCostCents, 210);
  assert.equal(m.commissionBps, 1250);
  assert.equal(managementInput.parse({ ...management, commissionBps: "0" }).commissionBps, 0);
});

test("rejeita comissão ausente, negativa ou acima de 100%", () => {
  for (const commissionBps of ["", "-1", "100,01", "abc", undefined]) {
    assert.equal(managementInput.safeParse({ ...management, commissionBps }).success, false);
  }
});

test("valida custo, estoque e códigos fiscais", () => {
  for (const change of [{ purchaseCostCents: "" }, { purchaseCostCents: "-1" }, { minStock: -1 }, { ncm: "123" }, { cest: "12345678" }]) {
    assert.equal(managementInput.safeParse({ ...management, ...change }).success, false);
  }
  assert.equal(managementInput.safeParse({ ...management, ncm: "01234567", cest: "0123456" }).success, true);
});

test("cadastro aceita estoque zero, exige decisão de publicação e dados de gestão", () => {
  assert.equal(productInput.safeParse(product).success, true);
  assert.equal(productInput.safeParse({ ...product, publishOnline: undefined }).success, false);
  assert.equal(productInput.safeParse({ ...product, management: undefined }).success, false);
});

test("rejeita código de barras duplicado entre variações", () => {
  assert.equal(productInput.safeParse({ ...product, variants: [{ size: "P", color: "Preto", stock: 1, barcode: "AC-1" }, { size: "M", color: "Preto", stock: 1, barcode: "ac-1" }] }).success, false);
});

test("código interno é gerado ou preservado quando não informado", () => {
  const barcode = variantBarcode("");
  assert.match(barcode, /^AC-[A-F0-9]{20}$/);
  assert.equal(variantBarcode("", barcode), barcode);
  assert.equal(variantBarcode("12345678", barcode), "12345678");
  assert.notEqual(variantBarcode(""), barcode);
});

test("aceita símbolo percentual sem interpretar como valor fracionado", () => {
  for (const commissionBps of ["15%", "15 %", "15,00%", "15.00%"]) {
    assert.equal(managementInput.parse({ ...management, commissionBps }).commissionBps, 1500);
  }
  assert.equal(managementInput.safeParse({ ...management, commissionBps: "101%" }).success, false);
});

test("peso líquido é limitado pelo peso bruto geral e por variação", () => {
  assert.equal(productInput.safeParse({ ...product, management: { ...management, netWeightGrams: 301 } }).success, false);
  const variant = { ...product.variants[0], netWeightGrams: 200, grossWeightGrams: 199 };
  assert.equal(productInput.safeParse({ ...product, variants: [variant] }).success, false);
  const valid = productInput.parse({ ...product, management: { ...management, netWeightGrams: 150, packagingType: "Envelope" }, variants: [{ ...variant, grossWeightGrams: 220 }] });
  assert.equal(valid.variants[0].grossWeightGrams, 220);
});

test("variação com preço ou cubagem próprios só pode ser cadastrada sem publicação", () => {
  const variants = [{ ...product.variants[0], priceOverrideCents: "139,90", packageHeightCm: 7 }];
  const saved = productInput.parse({ ...product, variants });
  assert.equal(saved.variants[0].priceOverrideCents, 13990);
  assert.equal(productInput.safeParse({ ...product, variants, publishOnline: true }).success, false);
  assert.equal(productInput.safeParse({ ...product, publishOnline: true }).success, true);
});
