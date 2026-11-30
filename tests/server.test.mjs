import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

let child, base, dir;
before(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "weather-server-test-"));
  const credentials = path.join(dir, "zont.json");
  await writeFile(credentials, JSON.stringify({ token: "test", client: "test" }));
  const socket = createServer();
  await new Promise(resolve => socket.listen(0, "127.0.0.1", resolve));
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  base = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, ["--import", "./tests/mock-upstream.mjs", "server.mjs"], {
    env: { ...process.env, PORT: String(port), HOST: "127.0.0.1", ZONT_CREDENTIALS_FILE: credentials, ZONT_ALERTS_ENABLED: "false" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Server did not start")), 10000);
    child.stdout.once("data", () => { clearTimeout(timer); resolve(); });
    child.once("exit", code => { clearTimeout(timer); reject(new Error(`Server exited: ${code}`)); });
  });
});
after(async () => { child?.kill(); await rm(dir, { recursive: true, force: true }); });

test("weather endpoint selects the city and rejects unknown cities", async () => {
  const moscow = await (await fetch(`${base}/api/weather`)).json();
  const sochi = await (await fetch(`${base}/api/weather?city=sochi`)).json();
  assert.equal(moscow.temperature, 5);
  assert.equal(sochi.temperature, 20);
  assert.equal(sochi.windGusts, 3);
  assert.equal((await (await fetch(`${base}/api/weather`)).json()).temperature, 5);
  assert.equal((await fetch(`${base}/api/weather?city=unknown`)).status, 400);
});

test("ZONT data and refresh method are exposed", async () => {
  const data = await (await fetch(`${base}/api/zont`)).json();
  assert.equal(data.indoorTemperature, 21);
  assert.equal(data.pressure, 1.5);
  assert.equal(data.stale, false);
  assert.equal((await fetch(`${base}/api/zont/refresh`)).status, 405);
  assert.equal((await fetch(`${base}/api/zont/refresh`, { method: "POST" })).status, 429);
});

test("pages, assets and old address are served", async () => {
  const redirect = await fetch(`${base}/nvrsk.html?x=1`, { redirect: "manual" });
  assert.equal(redirect.status, 301);
  assert.equal(redirect.headers.get("location"), "/sochi.html?x=1");
  for (const page of ["/", "/wind.html", "/sochi.html"]) {
    const response = await fetch(base + page);
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.match(html, /sochi\.html/);
    assert.match(html, /snow\.js/);
    assert.doesNotMatch(html, /sport\.html/);
  }
  assert.equal((await fetch(`${base}/site.css`)).status, 200);
  assert.equal((await fetch(`${base}/missing.html`)).status, 404);
});
