import { access, log } from "./access.mjs";
import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PressureAlerts } from "./pressure-alerts.mjs";
import { sendPressureEmail } from "./email-alerts.mjs";

const HOST = process.env.HOST || "127.0.0.1";
const PORT = Number(process.env.PORT || 8000);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "web", "data");
const CACHE_TTL_MS = 5 * 60 * 1000;
import { notifier } from "./telegram-alerts.mjs";
const telegramFile = process.env.ZONT_TELEGRAM_FILE;
const ZONT_POLL_MS = telegramFile ? 30000 : 3 * 60 * 1000;
const ZONT_CREDENTIALS_FILE = process.env.ZONT_CREDENTIALS_FILE || path.join(path.dirname(fileURLToPath(import.meta.url)), "zont-token.json");
const SMTP_CREDENTIALS_FILE = process.env.SMTP_CREDENTIALS_FILE || path.join(path.dirname(fileURLToPath(import.meta.url)), "smtp-credentials.json");
const ZONT_ALERT_STATE_FILE = process.env.ZONT_ALERT_STATE_FILE || path.join(path.dirname(fileURLToPath(import.meta.url)), "zont-alert-state.json");
const ZONT_ALERTS_ENABLED = process.env.ZONT_ALERTS_ENABLED === "true";

const OPENWEATHER_API_KEY = process.env.OPENWEATHER_API_KEY || "ba23e3e7888484e7a26b57b215d65200";
const WEATHER_CITIES = {
  moscow: { query: "Moscow,RU", name: "Москва" },
  sochi: { query: "Sochi,RU", name: "Сочи" },
  aleksin: { query: "Aleksin,RU", name: "Алексин" },
};

const contentTypes = {
  ".css": "text/css; charset=utf-8",
  ".gif": "image/gif",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
};

const weatherCache = new Map();
let zontCache = null;
let zontRawCache = null;
let zontRawFetchedAt = null;
let zontLastError = null;
let zontPending = null;
let zontLastAttempt = 0;
const pressureAlerts = new PressureAlerts({
  stateFile: ZONT_ALERT_STATE_FILE,
  send: reading => sendPressureEmail(SMTP_CREDENTIALS_FILE, reading),
});

async function fetchUpstream(service, endpoint, url, options, extra = {}) {
  const started = Date.now();
  const method = options.method || "GET";
  log("trace", "Upstream request started", { event: "upstream_request_start", service, endpoint, method, ...extra });
  try {
    const response = await fetch(url, options);
    log(response.ok ? "debug" : "error", "Upstream request completed", {
      event: "upstream_request", service, endpoint, method, status: response.status,
      duration_ms: Date.now() - started, ...extra,
    });
    return response;
  } catch (error) {
    log("error", "Upstream request failed", {
      event: "upstream_request", service, endpoint, method,
      duration_ms: Date.now() - started, error_type: error.name || "Error", ...extra,
    });
    throw error;
  }
}

const notifyZont = telegramFile && notifier(ZONT_ALERT_STATE_FILE + ".telegram", telegramFile);

async function pollZont() {
  if (zontPending) return zontPending;
  zontLastAttempt = Date.now();
  zontPending = (async () => {
    try {
      const { token, client } = JSON.parse(await readFile(ZONT_CREDENTIALS_FILE, "utf8"));
      if (!token || !client) throw new Error("Не заданы параметры подключения ZONT");
      const upstream = await fetchUpstream("zont", "/api/devices", "https://my.zont.online/api/devices", {
        method: "POST",
        redirect: "error",
        headers: { "X-ZONT-Token": token, "X-ZONT-Client": client, "Content-Type": "application/json" },
        body: JSON.stringify({ load_io: true }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!upstream.ok) throw new Error(`ZONT вернул HTTP ${upstream.status}`);
      const data = await upstream.json();
      if (!data.ok || !Array.isArray(data.devices)) throw new Error("Некорректный ответ ZONT");
      zontRawCache = data;
      zontRawFetchedAt = Date.now();
      const device = data.devices.find(item => item.io?.["last-boiler-state"]);
      if (!device) throw new Error("Термостат не найден в ответе ZONT");
      const state = device.io["last-boiler-state"];
      const sensor = device.thermometers?.find(item => item.is_assigned_to_slot && item.functions?.some(fn => fn.f === "control"))
        ?? device.thermometers?.find(item => item.is_assigned_to_slot);
      const mode = device.thermostat_ext_modes_config?.[device.thermostat_ext_mode]?.name;
      log("trace", "ZONT device data processed", {
        event: "zont_data_processed", online: typeof device.online === "boolean" ? device.online : null,
        has_signal: Number.isInteger(device.io?.["gsm-state"]?.level), has_indoor_sensor: Boolean(sensor),
      });
      zontCache = {
        time: typeof state.time === "number" ? state.time * 1000 : null,
        fetchedAt: Date.now(),
        online: device.online,
        signalLevel: Number.isInteger(device.io?.["gsm-state"]?.level) && device.io["gsm-state"].level >= 0 && device.io["gsm-state"].level <= 31
          ? device.io["gsm-state"].level : null,
        mode: typeof mode === "string" ? mode : null,
        indoorTemperature: sensor?.last_state === "ok" ? sensor.last_value : null,
        targetTemperature: state.target_temp,
        boilerTemperature: state.ot?.bt,
        boilerTargetTemperature: state.ot?.cs,
        hotWaterTemperature: state.ot?.dt,
        pressure: state.ot?.wp,
        boilerWorkSeconds: state.boiler_work_time,
        power: state.power,
        fault: state.fail,
      };
      zontLastError = null;
      notifyZont?.({ ...zontCache, flame: Array.isArray(state.ot?.s) ? state.ot.s.includes("fl") : undefined });
      if (ZONT_ALERTS_ENABLED) {
        void pressureAlerts.observe(zontCache).catch(error => log("error", `Pressure alert failed: ${error.message}`));
      }
    } catch (error) {
      notifyZont?.(null);
      zontLastError = "Не удалось получить данные ZONT";
      log("error", `ZONT request failed: ${error.message}`);
    }
  })().finally(() => { zontPending = null; });
  return zontPending;
}

function sendJson(response, status, body) {
  response.writeHead(status, {
    "Cache-Control": "no-store",
    "Content-Type": contentTypes[".json"],
  });
  response.end(JSON.stringify(body));
}

async function getWeather(city) {
  const cached = weatherCache.get(city);
  if (cached && Date.now() - cached.time < CACHE_TTL_MS) {
    log("debug", "Weather cache hit", { event: "cache_hit", service: "openweather", city });
    return cached.data;
  }
  const WEATHER_URL = new URL("https://api.openweathermap.org/data/2.5/weather");
  WEATHER_URL.search = new URLSearchParams({ q: WEATHER_CITIES[city].query, appid: OPENWEATHER_API_KEY, units: "metric", lang: "ru" }).toString();

  const upstream = await fetchUpstream("openweather", "/data/2.5/weather", WEATHER_URL, {
    headers: { "User-Agent": "mskweather-local/1.0" },
    signal: AbortSignal.timeout(10_000),
  }, { city });

  if (!upstream.ok) throw new Error(`OpenWeather вернул HTTP ${upstream.status}`);

  const data = await upstream.json();
  if (typeof data.main?.temp !== "number" || typeof data.wind?.speed !== "number") {
    throw new Error("OpenWeather вернул неожиданный формат данных");
  }

  const result = {
    city: data.name || WEATHER_CITIES[city].name,
    time: data.dt * 1000,
    temperature: data.main.temp,
    apparentTemperature: data.main.feels_like,
    humidity: data.main.humidity,
    pressure: data.main.pressure,
    temperatureMin: data.main.temp_min ?? null,
    temperatureMax: data.main.temp_max ?? null,
    seaLevelPressure: data.main.sea_level ?? null,
    groundLevelPressure: data.main.grnd_level ?? null,
    visibility: data.visibility ?? null,
    cloudiness: data.clouds?.all ?? null,
    sunrise: typeof data.sys?.sunrise === "number" ? data.sys.sunrise * 1000 : null,
    sunset: typeof data.sys?.sunset === "number" ? data.sys.sunset * 1000 : null,
    rain1h: data.rain?.["1h"] ?? null,
    rain3h: data.rain?.["3h"] ?? null,
    snow1h: data.snow?.["1h"] ?? null,
    snow3h: data.snow?.["3h"] ?? null,
    description: data.weather?.[0]?.description || "Текущая погода",
    icon: data.weather?.[0]?.icon || null,
    windSpeed: data.wind.speed,
    windDirection: data.wind.deg,
    windGusts: data.wind.gust ?? data.wind.speed,
    source: "OpenWeather",
  };
  weatherCache.set(city, { data: result, time: Date.now() });
  return result;
}

async function serveStatic(requestPath, response) {
  const relativePath = requestPath === "/" ? "index.html" : requestPath.replace(/^\/+/, "");
  const filePath = path.resolve(ROOT, relativePath);

  if (filePath !== ROOT && !filePath.startsWith(`${ROOT}${path.sep}`)) {
    response.writeHead(403);
    response.end("Forbidden");
    return;
  }

  try {
    const contents = await readFile(filePath);
    response.writeHead(200, {
      "Content-Type": contentTypes[path.extname(filePath).toLowerCase()] || "application/octet-stream",
    });
    response.end(contents);
  } catch (error) {
    response.writeHead(error.code === "ENOENT" ? 404 : 500, {
      "Content-Type": "text/plain; charset=utf-8",
    });
    response.end(error.code === "ENOENT" ? "Страница не найдена" : "Ошибка сервера");
  }
}

const server = http.createServer(async (request, response) => {
  const requestUrl = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`);

  const started = Date.now();
  if (requestUrl.pathname !== "/health") response.on("finish", () => log("debug", "Incoming request completed", { event: "http_request", method: request.method, path: requestUrl.pathname, status: response.statusCode, duration_ms: Date.now() - started }));

  try { if (await access(request, response, requestUrl)) return; }
  catch (error) { log("error", `Request failed: ${error.message}`); if (!response.headersSent) response.writeHead(500); response.end(); return; }

  if (requestUrl.pathname === "/nvrsk.html") {
    response.writeHead(301, { Location: `/sochi.html${requestUrl.search}` });
    response.end();
    return;
  }

  if (requestUrl.pathname === "/api/weather") {
    const city = requestUrl.searchParams.get("city") || "moscow";
    if (!Object.hasOwn(WEATHER_CITIES, city)) {
      sendJson(response, 400, { error: "Неизвестный город" });
      return;
    }
    try {
      sendJson(response, 200, await getWeather(city));
    } catch (error) {
      log("error", `Weather request failed: ${error.message}`);
      sendJson(response, 502, { error: "Не удалось получить актуальную погоду" });
    }
    return;
  }

  if (requestUrl.pathname === "/api/zont/refresh") {
    if (request.method !== "POST") {
      sendJson(response, 405, { error: "Метод не поддерживается" });
      return;
    }
    if (!zontPending && Date.now() - zontLastAttempt < 60_000) {
      sendJson(response, 429, { error: "Повторите обновление через минуту после предыдущего запроса" });
      return;
    }
    await pollZont();
    if (zontLastError) sendJson(response, 502, { error: zontLastError });
    else sendJson(response, 200, { ok: true });
    return;
  }

  if (requestUrl.pathname === "/api/zont/raw") {
    if (zontPending) await zontPending;
    if (zontRawCache) sendJson(response, 200, { data: zontRawCache, fetchedAt: zontRawFetchedAt, stale: Boolean(zontLastError) });
    else sendJson(response, 503, { error: zontLastError || "Данные ZONT пока загружаются" });
    return;
  }

  if (requestUrl.pathname === "/api/zont") {
    if (zontPending) await zontPending;
    if (zontCache) sendJson(response, 200, { ...zontCache, stale: Boolean(zontLastError) });
    else sendJson(response, 503, { error: zontLastError || "Данные ZONT пока загружаются" });
    return;
  }

  await serveStatic(decodeURIComponent(requestUrl.pathname), response);
});

server.listen(PORT, HOST, () => {
  log("info", "Server started", { event: "server_started", host: HOST, port: PORT });
  void pollZont();
  setInterval(pollZont, ZONT_POLL_MS);
});
