import { readFile } from 'node:fs/promises';

// Only query device state. Never print credentials or the complete account response.
try {
  let contents;
  try {
    contents = await readFile(new URL('./zont-token.json', import.meta.url), 'utf8');
    if (!contents.trim()) contents = await readFile(new URL('./zont-credentials.json', import.meta.url), 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    contents = await readFile(new URL('./zont-credentials.json', import.meta.url), 'utf8');
  }
  const config = JSON.parse(contents);
  const { login, password, token, client } = config;
  const nonempty = value => typeof value === 'string' && value.trim();
  if (!nonempty(client) || !(nonempty(token) || (nonempty(login) && nonempty(password)))) {
    throw new Error('Укажите client и token либо client, login и password в zont-credentials.json.');
  }
  const authentication = nonempty(token)
    ? { 'X-ZONT-Token': token }
    : { 'Authorization': `Basic ${Buffer.from(`${login}:${password}`, 'utf8').toString('base64')}` };
  const response = await fetch('https://my.zont.online/api/devices', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
    headers: {
      ...authentication,
      'X-ZONT-Client': client,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ load_io: true }),
  });
  if (!response.ok) throw new Error(`Сервер вернул HTTP ${response.status}.`);
  const result = await response.json();
  if (!result.ok || !Array.isArray(result.devices)) {
    throw new Error('API не подтвердило запрос или вернуло неожиданный формат.');
  }
  const devices = result.devices.map(device => ({
    device_id: device.device_id,
    name: device.name,
    devtype: device.devtype,
    firmware_version: device.firmware_version,
    thermostat_mode: device.thermostat_mode,
    thermostat_ext_mode: device.thermostat_ext_mode,
    thermometers: device.thermometers?.map(({ name, is_assigned_to_slot, last_value, last_value_time, last_state, functions }) =>
      ({ name, is_assigned_to_slot, last_value, last_value_time, last_state, functions })),
    boiler_state: device.io?.['last-boiler-state'],
    available_device_fields: Object.keys(device),
    available_io_fields: Object.keys(device.io ?? {}),
  }));
  console.log(JSON.stringify({ ok: true, devices }, null, 2));
} catch (error) {
  if (error.code === 'ENOENT') console.error('Создайте zont-credentials.json в папке проекта.');
  else if (error instanceof SyntaxError) console.error('Проверьте формат JSON в zont-credentials.json.');
  else if (error.name === 'TimeoutError') console.error('Превышено время ожидания ответа ZONT.');
  else if (error.message === 'fetch failed') console.error('Не удалось подключиться к серверу ZONT.');
  else console.error(error.message);
  process.exitCode = 1;
}
