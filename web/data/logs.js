const container = document.querySelector('#logs');
const status = document.querySelector('#status');
function renderLine(line) {
  let entry;
  try { entry = JSON.parse(line); } catch { entry = null; }
  const details = document.createElement('details');
  details.className = 'log-entry';
  const summary = document.createElement('summary');
  const time = document.createElement('time');
  const level = document.createElement('span');
  const message = document.createElement('strong');
  if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
    time.textContent = entry.timestamp ? new Date(entry.timestamp).toLocaleString('ru-RU') : '—';
    const severity = String(entry.level || 'INFO').toUpperCase();
    level.textContent = severity;
    level.className = 'level level-' + (['DEBUG', 'INFO', 'WARN', 'ERROR'].includes(severity) ? severity.toLowerCase() : 'other');
    message.textContent = String(entry.message ?? 'Запись журнала');
    const fields = document.createElement('dl');
    fields.className = 'fields';
    for (const [key, value] of Object.entries(entry)) {
      const dt = document.createElement('dt'); dt.textContent = key;
      const dd = document.createElement('dd'); dd.textContent = typeof value === 'object' ? JSON.stringify(value) : String(value);
      fields.append(dt, dd);
    }
    details.append(summary, fields);
  } else {
    time.textContent = 'Ранее'; level.textContent = 'LOG'; level.className = 'level level-other'; message.textContent = line;
    const raw = document.createElement('pre'); raw.textContent = line; details.append(summary, raw);
  }
  summary.append(time, level, message);
  return details;
}
async function refresh() {
  status.textContent = 'Загрузка…';
  try {
    const response = await fetch('/api/logs');
    if (response.status === 401) { location.href = '/login.html'; return; }
    const data = await response.json();
    if (!response.ok) { status.textContent = data.error || 'Ошибка загрузки'; return; }
    const lines = data.lines.filter(Boolean).reverse();
    container.replaceChildren(...lines.map(renderLine));
    status.textContent = lines.length ? `Показано записей: ${lines.length}. Нажмите на запись, чтобы увидеть поля.` : 'Записей пока нет';
  } catch { status.textContent = 'Ошибка соединения'; }
}
document.querySelector('#refresh').addEventListener('click', refresh);
document.querySelector('#logout').addEventListener('click', async () => { await fetch('/api/logout', {method:'POST'}); location.href = '/login.html'; });
refresh();
