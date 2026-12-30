// The model selects a diagnostic focus; operator-facing facts come from telemetry.
const CHECKS = {
  pressure: 'Сравнить давление при одинаковой температуре котла и проверить его динамику.',
  cycles: 'Сравнить частоту пусков и время горения с предыдущими часами.',
  telemetry: 'Проверить связь с ZONT и свежесть показаний.',
  fault: 'Проверить код аварии на котле и состояние питания.',
  observation: 'Продолжить наблюдение: этих данных недостаточно для вывода о причине изменений.',
};
const finite = n => Number.isFinite(n) ? Math.round(n*100)/100 : null;

export function modelFacts(reading, analysis = {}, now = Date.now()) {
  const fresh = reading?.online === true && Number.isFinite(reading.time) && now-reading.time <= 600000 && reading.time <= now+60000;
  return {
    fresh,
    current: fresh ? {
      pressure_bar: finite(reading.pressure), boiler_c: finite(reading.boilerTemperature),
      flame: typeof reading.flame === 'boolean' ? reading.flame : null,
      fault: typeof reading.fault === 'boolean' ? reading.fault : null,
      power: typeof reading.power === 'boolean' ? reading.power : null,
    } : null,
    hours: (analysis.rows ?? []).filter(r => r.h >= Math.floor(now/3600000)-6).slice(-6).map(r => ({
      hour_utc: new Date(r.h*3600000).toISOString().slice(0,13),
      observed_min: finite(r.seen/60000), burner_min: finite(r.on/60000), starts:r.starts,
      pressure_mean: r.pCount ? finite(r.pSum/r.pCount) : null,
    })),
  };
}

export function createLocalModel({url = process.env.ZONT_LLM_URL, model = process.env.ZONT_LLM_MODEL || 'qwen-15b', fetchImpl = fetch, timeout = 45000} = {}) {
  if (!url) return null;
  const endpoint = new URL(url);
  if (!['http:', 'https:'].includes(endpoint.protocol) || endpoint.username || endpoint.password) throw Error('Invalid ZONT_LLM_URL');
  return async facts => {
    const options = ['observation'];
    if (!facts.fresh) options.push('telemetry');
    if (facts.current?.fault || facts.current?.power === false) options.push('fault');
    if ((facts.current?.pressure_bar != null) || facts.hours.some(r => r.pressure_mean !== null)) options.push('pressure');
    if (facts.hours.some(r => r.observed_min > 0)) options.push('cycles');
    const schema = {type:'object', properties:{focus:{type:'string',enum:options}}, required:['focus'], additionalProperties:false};
    const response = await fetchImpl(endpoint, {
      method:'POST', redirect:'error', signal:AbortSignal.timeout(timeout),
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({model, stream:false, temperature:0, max_tokens:40,
        response_format:{type:'json_schema',json_schema:{name:'boiler_check',schema}},
        messages:[
          {role:'system',content:'Select the most useful next diagnostic check for a boiler. Return only JSON {"focus":"option"}. Prioritize fault/power failure, missing telemetry, low/falling pressure (<1 bar; recovery >=1.1), frequent starts (>=6/hour). Otherwise observation. Partial hours and missing data do not establish normal operation. Never control equipment. Options: '+options.join(', ')},
          {role:'user',content:JSON.stringify(facts)},
        ]}),
    });
    if (!response.ok) throw Error('Local model HTTP '+response.status);
    const reader = response.body.getReader();
    let size = 0;
    const chunks = [];
    try {
      for (;;) {
        const {done, value} = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 16384) throw Error('Local model response too large');
        chunks.push(Buffer.from(value));
      }
    } finally { await reader.cancel(); }
    const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (data.choices?.[0]?.finish_reason !== 'stop') throw Error('Incomplete model reply');
    const answer = JSON.parse(data.choices[0].message.content);
    if (!answer || Object.keys(answer).length !== 1 || !options.includes(answer.focus)) throw Error('Invalid model decision');
    const current = facts.current;
    const evidence = !facts.fresh ? 'Свежие показания недоступны.' : [
      current.pressure_bar !== null ? 'Давление '+current.pressure_bar+' бар.' : 'Давление неизвестно.',
      current.boiler_c !== null ? 'Температура котла '+current.boiler_c+' °C.' : '',
    ].filter(Boolean).join(' ');
    return {focus:answer.focus, text:'🤖 ZONT · локальная модель\n'+evidence+'\nСледующая проверка: '+CHECKS[answer.focus]+'\nПричина неисправности моделью не установлена.'};
  };
}
