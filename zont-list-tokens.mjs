import { readFile } from 'node:fs/promises';

try {
  const { login, password, client } = JSON.parse(await readFile(new URL('./zont-credentials.json', import.meta.url), 'utf8'));
  const response = await fetch('https://my.zont.online/api/widget/v3/authtokens', {
    method: 'GET', redirect: 'error', signal: AbortSignal.timeout(20000),
    headers: { Authorization: `Basic ${Buffer.from(`${login}:${password}`, 'utf8').toString('base64')}`, 'X-ZONT-Client': client },
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const result = await response.json();
  // Print only whether our requested client name exists, never token contents.
  console.log(JSON.stringify({ ok: result.ok, containsWeatherClient: JSON.stringify(result).includes('Weather ZONT') }));
} catch (error) {
  console.error(`Не удалось проверить список токенов: ${error.message}`);
  process.exitCode = 1;
}
