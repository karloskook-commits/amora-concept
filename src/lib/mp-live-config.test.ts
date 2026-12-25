import test from "node:test";
import assert from "node:assert/strict";
import { LIVE_ORIGIN, liveConfig, liveCheckoutEnabled, legacyCheckoutBlocked } from "./mp-live-config";

const env = {
  NODE_ENV: "production", APP_URL: LIVE_ORIGIN,
  MERCADO_PAGO_LIVE_ACCESS_TOKEN: "APP_USR-fake-credential-for-unit-test",
  MERCADO_PAGO_LIVE_WEBHOOK_SECRET: "fixture-secret-not-a-real-secret-12345",
  MERCADO_PAGO_LIVE_SELLER_ID: "123456789",
  MERCADO_PAGO_LIVE_APPLICATION_ID: "987654321",
  MERCADO_PAGO_LIVE_ENABLED: "true",
  MERCADO_PAGO_LIVE_WEBHOOK_READY: "true",
  MERCADO_PAGO_TEST_ENABLED: "false",
};
test("checkout real exige ambiente, dominio, credenciais e webhook habilitados", () => {
  assert.equal(liveCheckoutEnabled({}), false);
  assert.ok(liveConfig(env));
  assert.equal(liveCheckoutEnabled(env), true);
  for (const patch of [
    {NODE_ENV: "development"}, {APP_URL: "http://localhost:3000"},
    {MERCADO_PAGO_LIVE_ENABLED: "false"}, {MERCADO_PAGO_LIVE_WEBHOOK_READY: "false"},
    {MERCADO_PAGO_TEST_ENABLED: "true"}, {MERCADO_PAGO_LIVE_ACCESS_TOKEN: ""},
    {MERCADO_PAGO_LIVE_WEBHOOK_SECRET: "short"}, {MERCADO_PAGO_LIVE_APPLICATION_ID: ""},
    {MERCADO_PAGO_ACCESS_TOKEN: env.MERCADO_PAGO_LIVE_ACCESS_TOKEN},
    {MERCADO_PAGO_WEBHOOK_TEST_SECRET: env.MERCADO_PAGO_LIVE_WEBHOOK_SECRET},
  ]) assert.equal(liveCheckoutEnabled({ ...env, ...patch }), false);
});
test("producao bloqueia pedido legado sem reserva", () => {
  assert.equal(legacyCheckoutBlocked({ NODE_ENV: 'production' }), true);
  assert.equal(legacyCheckoutBlocked({ NODE_ENV: 'development' }), false);
});
