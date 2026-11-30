import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

test("snow follows Moscow calendar boundaries and updates while open", async () => {
  const source = await readFile(new URL("../web/data/snow.js", import.meta.url), "utf8");
  let now = "2026-11-29T20:59:59Z", enabled, update;
  class Clock extends Date { constructor() { super(now); } }
  vm.runInNewContext(source, { Date: Clock, Intl, document: { body: { classList: { toggle: (_, value) => { enabled = value; } } } }, setInterval: fn => { update = fn; } });
  assert.equal(enabled, false);
  for (const [time, expected] of [["2026-11-29T21:00:00Z", true], ["2027-01-01T00:00:00Z", true], ["2027-02-28T20:59:59Z", true], ["2027-02-28T21:00:00Z", false]]) {
    now = time;
    update();
    assert.equal(enabled, expected, time);
  }
});
