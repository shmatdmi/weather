import {readFile, writeFile, rename} from 'node:fs/promises';

import { analyze } from './boiler-analysis.mjs';

export function changes(prev, r, now = Date.now()) {
  const lines = [];
  function track(key, value, yes, no, initial = true) {
    if (typeof value !== 'boolean') return;
    if (prev[key] !== value && (key in prev || value === initial))
      lines.push(value ? yes : no);
    prev[key] = value;
  }
  prev.errors = r ? 0 : (prev.errors || 0) + 1;
  if (!r && prev.errors < 3) return lines;
  track('api', !!r, 'API снова доступен', 'Нет ответа от API ZONT', false);
  if (!r) return lines;
  track('online', r.online, 'Терминал снова на связи', 'Терминал вне сети', false);
  if (r.online !== true) return lines;
  const stale = !r.time || now-r.time > 600000 || r.time > now+60000 || r.time < prev.time;
  track('stale', stale, 'Нет свежих данных котла', 'Данные снова обновляются');
  if (stale) return lines;
  prev.time = r.time;
  track('fault', r.fault, '🚨 Авария котла', 'Авария снята');
  track('power', r.power, 'Питание восстановлено', '⚠️ Пропало питание', false);
  if (Number.isFinite(r.pressure) && r.pressure >= 0)
    track('low', r.pressure < 1, '⚠️ Давление ниже 1 бар', 'Давление восстановилось');
  if (!('flame' in prev) && typeof r.flame === 'boolean')
    lines.push('Мониторинг запущен. Горелка ' + (r.flame ? 'работает' : 'выключена'));
  track('flame', r.flame, '🔥 Горелка включилась', 'Горелка выключилась', null);
  if (lines.length) {
    if (Number.isFinite(r.boilerTemperature)) lines.push('Котёл ' + r.boilerTemperature + ' °C');
    if (Number.isFinite(r.pressure) && r.pressure >= 0) lines.push('Давление ' + r.pressure + ' бар');
  }
  return lines;
}

export function notifier(file, credentials) {
  let pending = Promise.resolve();
  return reading => {
    pending = pending.then(async () => {
      let state;
      try { state = JSON.parse(await readFile(file, 'utf8')); }
      catch (e) { if (e.code !== 'ENOENT') throw e; state = {queue: []}; }
      const save = async () => {
        await writeFile(file+'.tmp', JSON.stringify(state), {mode: 0o600});
        await rename(file+'.tmp', file);
      };
      const lines = changes(state, reading);
      if (lines.length) state.queue.push(['ZONT · '+new Date().toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})+' МСК', ...lines].join('\n'));
      try {
        state.analysis ??= {};
        state.queue.push(...analyze(state.analysis, reading));
      } catch {
        console.error('ZONT analysis failed');
      }
      await save();
      if (!state.queue.length || state.retry > Date.now()) return;
      const {token, chat} = JSON.parse(await readFile(credentials, 'utf8'));
      if (!/^\d+:[\w-]+$/.test(token) || !chat) throw Error();
      for (let i=0; i<5 && state.queue.length; i++) {
        const response = await fetch('https://api.telegram.org/bot'+token+'/sendMessage', {
          method:'POST', redirect:'error', signal:AbortSignal.timeout(5000),
          headers:{'Content-Type':'application/json'},
          body:JSON.stringify({chat_id:chat, text:state.queue[0]})
        });
        const data = await response.json();
        if (!response.ok || !data.ok) {
          state.retry = Date.now()+1000*(data.parameters?.retry_after || 30);
          await save();
          throw Error();
        }
        state.queue.shift();
        await save();
        console.info('ZONT Telegram delivered');
      }
    }).catch(() => console.error('ZONT Telegram notification failed'));
    return pending;
  };
}
