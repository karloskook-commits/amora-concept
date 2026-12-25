import test from "node:test";
import assert from "node:assert/strict";
import { sameStockSnapshot } from "./stock-edit";
test("edicao nao pode sobrescrever estoque alterado por compra ou reserva",()=>{
  const opened=[{id:"a",stock:5},{id:"b",stock:2}];
  assert.equal(sameStockSnapshot(opened,[...opened].reverse()),true);
  assert.equal(sameStockSnapshot(opened,[{id:"a",stock:4},opened[1]]),false);
  assert.equal(sameStockSnapshot(opened,[opened[0]]),false);
  assert.equal(sameStockSnapshot([opened[0],opened[0]],opened),false);
});
