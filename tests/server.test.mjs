import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

let child, base, dir, cookie;
const rawFetch = globalThis.fetch;
const fetch = (url, options = {}) => rawFetch(url, { ...options, headers: { ...options.headers, Cookie: cookie, Origin: base } });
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
    env: { ...process.env, PORT: String(port), HOST: "127.0.0.1", ZONT_CREDENTIALS_FILE: credentials, ZONT_ALERTS_ENABLED: "false", SITE_PIN: "2727", PHOTO_DIR: path.join(dir, "photos"), LOG_DIR: path.join(dir, "logs") },
    stdio: ["ignore", "pipe", "pipe"],
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Server did not start")), 10000);
    child.stdout.once("data", () => { clearTimeout(timer); resolve(); });
    child.once("exit", code => { clearTimeout(timer); reject(new Error(`Server exited: ${code}`)); });
  });
  const login = await rawFetch(base + "/api/login", { method: "POST", headers: { Origin: base }, body: JSON.stringify({ pin: "2727" }) });
  cookie = login.headers.get("set-cookie").split(";")[0];
});
after(async () => { child?.kill(); await rm(dir, { recursive: true, force: true }); });

test("PIN protects pages, uploads and logs", async () => {
  assert.equal((await rawFetch(base + "/season.js")).status, 200);
  assert.equal((await rawFetch(base + "/api/weather")).status, 401);
  assert.equal((await rawFetch(base + "/api/login", { method: "POST", headers: { Origin: base }, body: JSON.stringify({ pin: "000000" }) })).status, 401);
  assert.equal((await fetch(base + "/api/photos", { method: "POST", body: "invalid" })).status, 400);
  const data = Buffer.from([137,80,78,71,13,10,26,10,1,2,3]);
  const upload = await fetch(base + "/api/photos", { method: "POST", body: data });
  assert.equal(upload.status, 201);
  const { name } = await upload.json();
  assert.deepEqual(Buffer.from(await (await fetch(base + "/uploads/" + name)).arrayBuffer()), data);
  assert.deepEqual((await (await fetch(base + "/api/photos")).json()).files, [name]);
  assert.equal((await rawFetch(base + "/api/photos", { method: "POST", headers: { Cookie: cookie, Origin: "https://evil.example" }, body: data })).status, 403);
  assert.equal((await fetch(base + "/api/logs")).status, 200);
});

test("weather endpoint selects the city and rejects unknown cities", async () => {
  const moscow = await (await fetch(`${base}/api/weather`)).json();
  const sochi = await (await fetch(`${base}/api/weather?city=sochi`)).json();
  const aleksin = await (await fetch(`${base}/api/weather?city=aleksin`)).json();
  assert.equal(aleksin.city, "Aleksin,RU");
  assert.equal(moscow.temperature, 5);
  assert.equal(sochi.temperature, 20);
  assert.equal(sochi.windGusts, 3);
  assert.equal(sochi.pressure, 1013);
  assert.equal(sochi.temperatureMin, 19);
  assert.equal(sochi.temperatureMax, 21);
  assert.equal(sochi.seaLevelPressure, 1014);
  assert.equal(sochi.groundLevelPressure, 1008);
  assert.equal(sochi.visibility, 10000);
  assert.equal(sochi.cloudiness, 0);
  assert.equal(sochi.sunrise, 900000);
  assert.equal(sochi.sunset, 1800000);
  assert.equal(sochi.rain1h, 0);
  assert.equal(sochi.snow1h, null);
  assert.equal((await (await fetch(`${base}/api/weather`)).json()).temperature, 5);
  assert.equal((await fetch(`${base}/api/weather?city=unknown`)).status, 400);
});

test("MCP exposes read-only weather, ZONT and status tools", async () => {
  const client = new Client({ name: "weather-test", version: "1.0.0" });
  const transport = new StdioClientTransport({ command: process.execPath, args: ["mcp-server.mjs"], env: { ...process.env, SITE_PIN: "2727", WEATHER_SITE_URL: base } });
  try {
    await client.connect(transport);
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map(tool => tool.name).sort(), ["get_site_status", "get_weather", "get_zont"]);
    assert.ok(tools.every(tool => tool.annotations.readOnlyHint));
    const weather = await client.callTool({ name: "get_weather", arguments: { city: "sochi" } });
    assert.equal(JSON.parse(weather.content[0].text).temperature, 20);
    const aleksin = await client.callTool({ name: "get_weather", arguments: { city: "aleksin" } });
    assert.equal(JSON.parse(aleksin.content[0].text).city, "Aleksin,RU");
    const zont = await client.callTool({ name: "get_zont", arguments: {} });
    assert.equal(JSON.parse(zont.content[0].text).pressure, 1.5);
    const status = await client.callTool({ name: "get_site_status", arguments: {} });
    assert.equal(JSON.parse(status.content[0].text).status, "ok");
    const invalid = await client.callTool({ name: "get_weather", arguments: { city: "other" } });
    assert.equal(invalid.isError, true);
  } finally { await client.close(); }
});

test("ZONT data and refresh method are exposed", async () => {
  const data = await (await fetch(`${base}/api/zont`)).json();
  assert.equal(data.indoorTemperature, 21);
  assert.equal(data.pressure, 1.5);
  assert.equal(data.signalLevel, 29);
  assert.equal(data.stale, false);
  assert.equal((await fetch(`${base}/api/zont/refresh`)).status, 405);
  assert.equal((await fetch(`${base}/api/zont/refresh`, { method: "POST" })).status, 429);
});

test("logs contain JSON records for upstream requests, cache and incoming traffic without secrets", async () => {
  let records = [];
  for (let attempt = 0; attempt < 30; attempt++) {
    const data = await (await fetch(base + "/api/logs")).json();
    records = data.lines.filter(Boolean).map(line => JSON.parse(line));
    if (records.some(x => x.event === "upstream_request" && x.service === "zont") && records.some(x => x.event === "upstream_request" && x.service === "openweather") && records.some(x => x.event === "cache_hit")) break;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  for (const service of ["zont", "openweather"]) {
    const entry = records.find(x => x.event === "upstream_request" && x.service === service);
    assert.equal(entry?.status, 200);
    assert.equal(typeof entry.duration_ms, "number");
  }
  assert.ok(records.some(x => x.event === "cache_hit" && x.city === "moscow"));
  assert.ok(records.some(x => x.event === "http_request" && x.path === "/api/login"));
  assert.doesNotMatch(JSON.stringify(records), /123456|2727|X-ZONT-Token|appid|weather_session/);
});

test("trace diagnostics are kept out of the site journal", async () => {
  let trace = [];
  for (let attempt = 0; attempt < 30; attempt++) {
    try { trace = (await readFile(path.join(dir, "logs", "trace.log"), "utf8")).trim().split("\n").map(line => JSON.parse(line)); } catch (error) { if (error.code !== "ENOENT") throw error; }
    if (trace.some(record => record.event === "zont_data_processed")) break;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  assert.ok(trace.some(record => record.level === "TRACE" && record.event === "upstream_request_start" && record.service === "zont"));
  assert.ok(trace.some(record => record.event === "zont_data_processed" && record.has_signal === true));
  assert.doesNotMatch(JSON.stringify(trace), /2727|X-ZONT-Token|weather_session|appid/);
  const { lines } = await (await fetch(base + "/api/logs")).json();
  assert.ok(lines.every(line => !line.includes('"level":"TRACE"')));
});

test("pages, assets and old address are served", async () => {
  const redirect = await fetch(`${base}/nvrsk.html?x=1`, { redirect: "manual" });
  assert.equal(redirect.status, 301);
  assert.equal(redirect.headers.get("location"), "/sochi.html?x=1");
  for (const page of ["/", "/wind.html", "/sochi.html", "/aleksin.html"]) {
    const response = await fetch(base + page);
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.match(html, /sochi\.html/);
    assert.match(html, /aleksin\.html/);
    assert.match(html, /snow\.js/);
    assert.doesNotMatch(html, /sport\.html/);
  }
  assert.match(await (await fetch(`${base}/aleksin.html`)).text(), /data-city="aleksin"/);
  assert.equal((await fetch(`${base}/site.css`)).status, 200);
  assert.equal((await fetch(`${base}/missing.html`)).status, 404);
});
