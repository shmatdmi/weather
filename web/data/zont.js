const zontFields = Object.fromEntries([
  "status", "indoor", "target", "mode", "boiler", "boiler-target", "water",
  "pressure", "work", "power", "fault", "updated", "refresh", "signal",
].map(name => [name, document.querySelector(`#zont-${name}`)]));

function zontNumber(value, unit) {
  return typeof value === "number" && Number.isFinite(value)
    ? `${new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 }).format(value)} ${unit}` : "—";
}

async function loadZont(force = false) {
  zontFields.refresh.disabled = true;
  if (force) zontFields.status.textContent = "Обновляем данные термостата…";
  try {
    if (force) {
      const refreshResponse = await fetch("/api/zont/refresh", { method: "POST", cache: "no-store" });
      if (!refreshResponse.ok) throw new Error((await refreshResponse.json()).error || "Не удалось обновить данные");
    }
    const response = await fetch("/api/zont", { cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Не удалось загрузить данные");
    zontFields.indoor.textContent = zontNumber(data.indoorTemperature, "°C");
    zontFields.signal.textContent = Number.isInteger(data.signalLevel) && data.signalLevel >= 0 && data.signalLevel <= 31
      ? `${Math.round(data.signalLevel / 31 * 100)} % (${data.signalLevel}/31)` : "—";
    zontFields.target.textContent = zontNumber(data.targetTemperature, "°C");
    zontFields.mode.textContent = data.mode || "—";
    zontFields.boiler.textContent = zontNumber(data.boilerTemperature, "°C");
    zontFields["boiler-target"].textContent = zontNumber(data.boilerTargetTemperature, "°C");
    zontFields.water.textContent = zontNumber(data.hotWaterTemperature, "°C");
    zontFields.pressure.textContent = zontNumber(data.pressure, "бар");
    zontFields.work.textContent = zontNumber(data.boilerWorkSeconds, "с");
    zontFields.power.textContent = typeof data.power === "boolean" ? (data.power ? "есть" : "нет") : "—";
    zontFields.fault.textContent = typeof data.fault === "boolean" ? (data.fault ? "есть" : "нет") : "—";
    zontFields.updated.textContent = data.time ? new Intl.DateTimeFormat("ru-RU", {
      dateStyle: "long", timeStyle: "short", timeZone: "Europe/Moscow",
    }).format(new Date(data.time)) : "—";
    zontFields.status.textContent = data.stale ? "Нет связи с ZONT. Показаны последние полученные данные."
      : data.online === false ? "Термостат не на связи. Показаны последние полученные данные."
      : force ? "Данные обновлены. Автоматическое обновление — каждые 3 минуты."
      : "Данные обновляются каждые 3 минуты";
  } catch (error) {
    zontFields.status.textContent = error.message || "Не удалось загрузить данные термостата";
  } finally {
    zontFields.refresh.disabled = false;
  }
}

zontFields.refresh.addEventListener("click", () => loadZont(true));
loadZont();
setInterval(loadZont, 3 * 60 * 1000);
