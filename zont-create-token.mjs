import { readFile, writeFile } from 'node:fs/promises';

try {
  const credentials = JSON.parse(await readFile(new URL('./zont-credentials.json', import.meta.url), 'utf8'));
  const { login, password, client } = credentials;
  if (![login, password, client].every(value => typeof value === 'string' && value.trim())) {
    throw new Error('Укажите login, password и client в zont-credentials.json.');
  }
  const tokenFile = new URL('./zont-token.json', import.meta.url);
  // Reserve the destination before creating a token so an existing token is never overwritten.
  try {
    await writeFile(tokenFile, '', { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if (error.code !== 'EEXIST' || (await readFile(tokenFile, 'utf8')).trim()) throw error;
  }
  let tokenSaved = false;
  try {
    const response = await fetch('https://my.zont.online/api/get_authtoken', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20000),
      headers: {
        'Authorization': `Basic ${Buffer.from(`${login}:${password}`, 'utf8').toString('base64')}`,
        'X-ZONT-Client': client,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ client_name: 'Weather ZONT' }),
    });
    if (!response.ok) throw new Error(`Сервер вернул HTTP ${response.status}.`);
    const result = await response.json();
    if (!result.ok || typeof result.token !== 'string' || !result.token) {
      throw new Error('API не подтвердило создание токена.');
    }
    await writeFile(tokenFile, JSON.stringify({ token: result.token, client }, null, 2) + '\n', { mode: 0o600 });
    tokenSaved = true;
    console.log('Токен создан и сохранён в zont-token.json.');
  } finally {
    if (!tokenSaved) {
      // Leave the reserved file in place: a request may have succeeded despite a network error.
      console.error('Токен не сохранён; проверьте список токенов и пустой zont-token.json перед повтором.');
    }
  }
} catch (error) {
  if (error.code === 'ENOENT') console.error('Создайте zont-credentials.json в папке проекта.');
  else if (error.code === 'EEXIST') console.error('zont-token.json уже существует; новый токен не запрашивался.');
  else if (error instanceof SyntaxError) console.error('Проверьте формат JSON в zont-credentials.json.');
  else if (error.message === 'fetch failed') console.error('Не удалось подключиться к серверу ZONT.');
  else console.error(error.message);
  process.exitCode = 1;
}
