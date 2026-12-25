import test from "node:test";
import assert from "node:assert/strict";
import { evaluateCoupon } from "./coupons";
const base = { type: "PERCENT", value: 10, minSubtotal: 1000, active: true, expiresAt: null, maxUses: null, usedCount: 0 };
test("aplica cupom percentual", () => { assert.deepEqual(evaluateCoupon(base, 5000), { ok: true, discount: 500 }); });
test("recusa cupom inativo", () => { const result = evaluateCoupon({ ...base, active: false }, 5000); assert.equal(result.ok, false); });
