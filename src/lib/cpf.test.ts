import test from "node:test";
import assert from "node:assert/strict";
import { isValidCpf, formatCpf, formatZip } from "./cpf";
test("valida CPF", () => { assert.equal(isValidCpf("529.982.247-25"), true); assert.equal(isValidCpf("111.111.111-11"), false); });
test("formata CPF e CEP", () => { assert.equal(formatCpf("52998224725"), "529.982.247-25"); assert.equal(formatZip("69000000"), "69000-000"); });
