import {readFile, writeFile, rename} from 'node:fs/promises';

import { analyze } from './boiler-analysis.mjs';
import { createLocalModel, modelFacts } from './boiler-llm.mjs';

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
    track('low', r.pressure < (prev.low ? 1.1 : 1), '⚠️ Давление ниже 1 бар', 'Давление восстановилось (не ниже 1,1 бар)');
  if (!('flame' in prev) && typeof r.flame === 'boolean')
    lines.push('Мониторинг запущен. Горелка ' + (r.flame ? 'работает' : 'выключена'));
  track('flame', r.flame, '🔥 Горелка включилась', 'Горелка выключилась', null);
  if (lines.length) {
    if (Number.isFinite(r.boilerTemperature)) lines.push('Котёл ' + r.boilerTemperature + ' °C');
    if (Number.isFinite(r.pressure) && r.pressure >= 0) lines.push('Давление ' + r.pressure + ' бар');
  }
  return lines;
}

export function notifier(file, credentials, {model = createLocalModel(), fetchImpl = fetch, now = Date.now} = {}) {
  let pending = Promise.resolve();
  let modelBusy = false;
  const load = async () => {
    try { return JSON.parse(await readFile(file, 'utf8')); }
    catch (e) { if (e.code !== 'ENOENT') throw e; return {queue: []}; }
  };
  const persist = async state => {
    await writeFile(file+'.tmp', JSON.stringify(state), {mode: 0o600});
    await rename(file+'.tmp', file);
  };
  return reading => {
    pending = pending.then(async () => {
      const state = await load();
      const save = () => persist(state);
      const lines = changes(state, reading, now());
      if (lines.length) state.queue.push(['ZONT · '+new Date().toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})+' МСК', ...lines].join('\n'));
      let analysis = [];
      try {
        state.analysis ??= {};
        analysis = analyze(state.analysis, reading, now());
        state.queue.push(...analysis);
      } catch {
        console.error('ZONT analysis failed');
      }
      const daily = analysis.some(line => line.startsWith('📊'));
      const explain = analysis.length > 0 || lines.some(line => /⚠️|🚨|Нет |вне сети/.test(line));
      const runModel = model && !modelBusy && (daily || now() >= (state.llm?.nextAt ?? 0));
      const observedAt = now();
      if (runModel) state.llm = {...state.llm, status:'running', nextAt:observedAt+3600000};
      await save();
      if (runModel) {
        modelBusy = true;
        // Never await inference in the telemetry or notification queue.
        const facts = modelFacts(reading, state.analysis, observedAt);
        Promise.resolve().then(() => model(facts)).then(result => ({result}), () => ({error:true})).then(outcome => {
          pending = pending.then(async () => {
            const latest = await load();
            latest.llm = {...latest.llm, status:outcome.error ? 'unavailable' : 'ok', completedAt:now()};
            if (outcome.result) {
              latest.llm.last = {observedAt, ...outcome.result};
              if (explain && now()-observedAt < 300000) latest.queue.push(outcome.result.text);
            }
            await persist(latest);
            console.info(outcome.error ? 'ZONT local model unavailable; rule monitoring active' : 'ZONT local model analysis completed');
          }).catch(() => console.error('ZONT local model state failed')).finally(() => { modelBusy = false; });
        });
      }
      if (!state.queue.length || state.retry > Date.now()) return;
      const {token, chat} = JSON.parse(await readFile(credentials, 'utf8'));
      if (!/^\d+:[\w-]+$/.test(token) || !chat) throw Error();
      for (let i=0; i<5 && state.queue.length; i++) {
        const response = await fetchImpl('https://api.telegram.org/bot'+token+'/sendMessage', {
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
