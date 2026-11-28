import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { PressureAlerts } from "../pressure-alerts.mjs";

test("low pressure alerts once, persists through restart and rearms on recovery", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "zont-alert-test-"));
  const stateFile = path.join(dir, "state.json");
  const time = Date.now();
  let sent = 0;
  const send = async () => { sent++; };
  const alerts = new PressureAlerts({ stateFile, send, now: () => time });
  await alerts.observe({ pressure: 0.9, time, online: true });
  await alerts.observe({ pressure: 0.8, time, online: true });
  assert.equal(sent, 1);
  const restarted = new PressureAlerts({ stateFile, send, now: () => time });
  await restarted.observe({ pressure: 0.7, time, online: true });
  assert.equal(sent, 1);
  await restarted.observe({ pressure: 1, time, online: true });
  await restarted.observe({ pressure: 0.9, time, online: true });
  assert.equal(sent, 2);
});

test("ignores stale, missing and offline readings and retries a failed send", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "zont-alert-test-"));
  const time = Date.now();
  let attempts = 0;
  const alerts = new PressureAlerts({
    stateFile: path.join(dir, "state.json"), now: () => time,
    send: async () => { if (++attempts === 1) throw new Error("temporary failure"); },
  });
  await alerts.observe({ pressure: 0.5, time: time - 11 * 60_000, online: true });
  await alerts.observe({ pressure: undefined, time, online: true });
  await alerts.observe({ pressure: 0.5, time, online: false });
  assert.equal(attempts, 0);
  await assert.rejects(alerts.observe({ pressure: 0.5, time, online: true }));
  await alerts.observe({ pressure: 0.5, time, online: true });
  assert.equal(attempts, 2);
});
