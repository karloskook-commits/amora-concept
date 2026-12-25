import test from "node:test";
import assert from "node:assert/strict";
import { LIVE_ORIGIN, type LiveConfig } from "./mp-live-config";
import { buildLivePayload, liveProvider } from "./mp-live-provider";

const config: LiveConfig = {token:"APP_USR-fake-credential-for-tests",secret:"fake-secret",sellerId:"12345",applicationId:"98765",origin:LIVE_ORIGIN};
const draft = { id: "mp-live-0123456789abcdef0123456789abcdef", number: 11, email: "fixture@amora.invalid", totalCents: 24500, shippingCents: 500, items: [{ productName: "Scrub teste", quantity: 2, unitCents: 12000 }] };

test("payload inclui frete e nao exclui Pix ou cartoes", () => {
  const body = buildLivePayload(draft, LIVE_ORIGIN);
  assert.equal(body.total_amount, "245.00");
  assert.equal(body.items[1].unit_price, "5.00");
  assert.equal(body.config.online.success_url, LIVE_ORIGIN + "/conta");
  assert.equal(body.expiration_time,"P1D");
  assert.equal(body.config.online.retries.allowed,false);
  assert.equal("payment_methods" in body, false);
  assert.throws(() => buildLivePayload({...draft, totalCents:24501}, LIVE_ORIGIN));
});
test("provedor simulado usa conta correta e idempotencia distinta para cancelamento", async () => {
  const calls: {url: string; method?: string; key: string | null}[] = [];
  const fake: typeof fetch = async (input, init) => {
    const url = String(input);
    const h = new Headers(init?.headers);
    calls.push({ url, method: init?.method, key: h.get("X-Idempotency-Key") });
    assert.ok(url.startsWith("https://api.mercadopago.com/"));
    assert.equal(h.get("Authorization"), "Bearer " + config.token);
    return Response.json(url.endsWith("/users/me") ? {id:12345,site_id:"MLB"} : {});
  };
  const p = liveProvider(config, fake);
  await p.assertSeller();
  await p.create(draft);
  await p.create(draft);
  await p.cancel("ORDSIMULATED0001");
  assert.ok(calls[1].key);
  assert.equal(calls[1].key,calls[2].key);
  assert.notEqual(calls[1].key,calls[3].key);
  assert.match(calls[3].url,/\/cancel$/);
  assert.throws(() => p.get("ORDTST0001"));
  await assert.rejects(() => liveProvider({...config,sellerId:"999"},fake).assertSeller());
});
