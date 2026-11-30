const status = document.querySelector("#status");
const output = document.querySelector("#data");
const refresh = document.querySelector("#refresh");

async function loadData(force = false) {
  refresh.disabled = true;
  if (force) status.textContent = "Обновляем данные ZONT…";
  try {
    if (force) {
      const refreshResponse = await fetch("/api/zont/refresh", { method: "POST", cache: "no-store" });
      if (!refreshResponse.ok) throw new Error((await refreshResponse.json()).error || "Не удалось обновить данные ZONT");
    }
    const response = await fetch("/api/zont/raw", { cache: "no-store" });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Не удалось загрузить данные ZONT");
    output.textContent = JSON.stringify(result.data, null, 2);
    const time = new Intl.DateTimeFormat("ru-RU", { dateStyle: "long", timeStyle: "medium", timeZone: "Europe/Moscow" }).format(new Date(result.fetchedAt));
    status.textContent = `${result.stale ? "Нет связи с ZONT. Последние полученные данные" : "Данные получены"}: ${time} (Москва)`;
  } catch (error) {
    status.textContent = error.message || "Не удалось загрузить данные ZONT";
  } finally {
    refresh.disabled = false;
  }
}

refresh.addEventListener("click", () => loadData(true));
loadData();
setInterval(loadData, 3 * 60 * 1000);
