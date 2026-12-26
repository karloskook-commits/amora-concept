import test from "node:test";
import assert from "node:assert/strict";
import { startVisiblePolling, type PollHost } from "./visible-polling";

function fixture() {
  let visible = true;
  let timer: (() => void) | undefined;
  let event: (() => void) | undefined;
  const host: PollHost = {
    visible: () => visible,
    schedule(callback) {
      assert.equal(timer, undefined, "only one scheduled refresh");
      timer = callback;
      return () => { if (timer === callback) timer = undefined; };
    },
    subscribe(callback) {
      event = callback;
      return () => { event = undefined; };
    },
  };
  return {
    host, setVisible(value: boolean) { visible = value; event?.(); },
    focus() { event?.(); },
    tick() { const callback = timer; timer = undefined; callback?.(); },
    hasTimer() { return !!timer; },
  };
}
const settle = () => new Promise<void>(resolve => setImmediate(resolve));

test("consulta imediatamente, continua após muitas rodadas e retoma ao voltar do banco", async () => {
  const f = fixture();
  let reads = 0;
  const stop = startVisiblePolling(async () => { reads++; }, 5000, f.host);
  await settle();
  assert.equal(reads, 1);
  for (let i = 0; i < 30; i++) { f.tick(); await settle(); }
  assert.equal(reads, 31); // 150s: the previous two-minute cutoff is gone.
  f.setVisible(false);
  assert.equal(f.hasTimer(), false);
  f.tick(); await settle();
  assert.equal(reads, 31);
  f.setVisible(true); await settle();
  assert.equal(reads, 32);
  f.focus(); await settle();
  assert.equal(reads, 33);
  stop();
  f.tick(); f.focus(); await settle();
  assert.equal(reads, 33);
  assert.equal(f.hasTimer(), false);
});

test("não sobrepõe consultas, cancela a requisição ao sair e não continua depois", async () => {
  const f = fixture();
  let reads = 0;
  let signal: AbortSignal | undefined;
  let finish: (() => void) | undefined;
  const stop = startVisiblePolling(s => {
    signal = s; reads++;
    return new Promise<void>(resolve => { finish = resolve; });
  }, 5000, f.host);
  f.focus(); f.focus(); f.setVisible(false); f.setVisible(true);
  assert.equal(reads, 1);
  stop();
  assert.equal(signal?.aborted, true);
  finish?.();
  await settle();
  assert.equal(f.hasTimer(), false);
});

test("recupera a atualização depois de falha de rede sem cobrar ou duplicar consultas", async () => {
  const f = fixture();
  let calls = 0;
  const stop = startVisiblePolling(async () => {
    calls++;
    if (calls === 1) throw new Error("sem rede");
  }, 5000, f.host);
  await settle();
  assert.equal(f.hasTimer(), true);
  f.tick(); await settle();
  assert.equal(calls, 2);
  stop();
});
