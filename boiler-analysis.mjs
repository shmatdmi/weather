const H = 3600000;
const sum = (rows, key) => rows.reduce((n, r) => n + r[key], 0);
const mean = r => r.pCount >= 10 ? r.pSum / r.pCount : null;
const duty = r => r.on / r.seen;

// Third nearest neighbour distance in starts and burner duty cycle.
function score(row, history) {
  return history.filter(x => x !== row).map(x =>
    Math.hypot((row.starts-x.starts)/3, (duty(row)-duty(x))/0.35)
  ).sort((a,b) => a-b)[2];
}

export function unusual(row, history) {
  if (row.seen < 45*60000 || history.length < 48) return false;
  const scores = history.map(x => score(x, history)).sort((a,b) => a-b);
  return score(row, history) > Math.max(1, 1.5*scores[Math.floor(scores.length*0.95)]);
}

function report(day, rows, trained) {
  const pressure = rows.filter(r => r.pCount);
  return [
    '📊 ZONT · ' + new Date(day*24*H).toISOString().slice(0,10) + ' МСК',
    'Наблюдение за горелкой — ' + (sum(rows,'seen')/H).toFixed(1) + ' из 24 ч',
    ...(sum(rows,'seen') ? ['Пусков — '+sum(rows,'starts'),
      'Горение ≈ '+Math.round(sum(rows,'on')/60000)+' мин'] : []),
    pressure.length ? 'Давление '+Math.min(...pressure.map(r=>r.min))+'–'+Math.max(...pressure.map(r=>r.max))+' бар' : 'Нет данных давления',
    'Предупреждений анализа — '+sum(rows,'alerts'),
    trained ? 'Сравнение с историей активно' : 'Модель накапливает историю'
  ].join('\n');
}

export function analyze(a, r, now = Date.now()) {
  const hour = Math.floor(now/H);
  const day = Math.floor((hour+3)/24);
  a.rows ??= [];
  a.nextDay ??= day;
  const messages = [];
  a.rows = a.rows.filter(x => x.h >= hour-336);
  let row = a.rows.at(-1);
  if (!row || row.h < hour) {
    const history = a.rows.filter(x => x !== row && x.seen >= 45*60000);
    if (row?.h === hour-1) {
      if (unusual(row, history) && hour >= (a.modelAfter ?? 0)) {
        messages.push('⚠️ Необычная работа за прошлый час по сравнению с историей. Пусков — '+row.starts+', горение ≈ '+Math.round(row.on/60000)+' мин.');
        row.alerts++;
        a.modelAfter = hour+6;
      }
      const p = a.rows.slice(-6).map(mean);
      if (p.length === 6 && a.rows.at(-6).h === hour-6 && p.every(x=>x !== null)) {
        const drop = (p[0]+p[1]-p[4]-p[5])/2;
        const middle = (p[2]+p[3])/2;
        if (drop >= 0.19999 && middle < (p[0]+p[1])/2 && middle > (p[4]+p[5])/2 && !a.falling) {
          messages.push('📉 За 6 ч среднее давление снизилось на '+drop.toFixed(2)+' бар между первой и последней парой часов. Сверьте показания при сходной температуре котла.');
          row.alerts++;
          a.falling = true;
        }
        if (drop < 0.1) a.falling = false;
      }
    }
    row = {h:hour, starts:0, seen:0, on:0, pCount:0, pSum:0, alerts:0};
    a.rows.push(row);
  }
  if ((hour+3)%24 >= 9 && a.nextDay < day) {
    messages.push(report(day-1, a.rows.filter(x=>Math.floor((x.h+3)/24)===day-1),
      a.rows.filter(x=>x.seen>=45*60000).length>=48));
    a.nextDay = day;
  }
  if (!r?.online || !Number.isFinite(r.time) || now-r.time>180000 || r.time>now+60000 ||
      r.time <= (a.time ?? 0)) return messages;
  const dt = r.time-a.time;
  if (dt <= 180000 && typeof a.flame === 'boolean' && typeof r.flame === 'boolean') {
    const elapsed = Math.max(0, Math.min(now-a.observed,180000));
    const current = Math.min(elapsed, now-hour*H);
    row.seen += current;
    if (a.flame) row.on += current;
    const previous = a.rows.at(-2);
    if (previous?.h === hour-1) {
      previous.seen += elapsed-current;
      if (a.flame) previous.on += elapsed-current;
    }
    if (!a.flame && r.flame) {
      row.starts++;
      a.starts = [...(a.starts ?? []),r.time].filter(t=>t>r.time-H);
      if (a.starts.length >= 6 && now >= (a.warnAfter ?? 0)) {
        messages.push('⚠️ Частые включения горелки. За последние 60 минут зарегистрировано пусков — '+a.starts.length+'.');
        row.alerts++;
        a.warnAfter = now+H;
      }
    }
  }
  Object.assign(a,{time:r.time, observed:now, flame:r.flame});
  if (Number.isFinite(r.pressure) && r.pressure >= 0) {
    row.pCount++;
    row.pSum += r.pressure;
    row.min = Math.min(row.min ?? Infinity,r.pressure);
    row.max = Math.max(row.max ?? 0,r.pressure);
  }
  return messages;
}
