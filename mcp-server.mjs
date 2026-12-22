import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

const base = new URL(process.env.WEATHER_SITE_URL || 'https://84.54.57.64:777');
if (base.protocol !== 'https:' && !(base.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname))) {
  throw new Error('WEATHER_SITE_URL must use HTTPS, except for localhost');
}
if (base.username || base.password || base.pathname !== '/' || base.search || base.hash) throw new Error('WEATHER_SITE_URL must be an origin');
const pin = process.env.SITE_PIN;
if (!/^\d{4,}$/.test(pin || '')) throw new Error('Set SITE_PIN to the site PIN');
let cookie;

async function login() {
  const response = await fetch(new URL('/api/login', base), {
    method: 'POST', headers: { Origin: base.origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin }), signal: AbortSignal.timeout(10000), redirect: 'error',
  });
  if (!response.ok) throw new Error(`Не удалось войти на сайт (HTTP ${response.status})`);
  cookie = response.headers.get('set-cookie')?.split(';')[0];
  if (!cookie?.startsWith('weather_session=')) throw new Error('Сайт не выдал сессию');
}

async function request(path) {
  if (!cookie) await login();
  const get = () => fetch(new URL(path, base), { headers: { Cookie: cookie }, signal: AbortSignal.timeout(15000), redirect: 'error' });
  let response = await get();
  if (response.status === 401) { cookie = undefined; await login(); response = await get(); }
  if (!response.ok) throw new Error(`Сайт вернул HTTP ${response.status}`);
  return response.json();
}

const server = new McpServer({ name: 'mskweather', version: '1.0.0' });
const annotations = { readOnlyHint: true, destructiveHint: false, openWorldHint: true };
const result = async fn => {
  try { return { content: [{ type: 'text', text: JSON.stringify(await fn()) }] }; }
  catch (error) { return { isError: true, content: [{ type: 'text', text: error.message }] }; }
};
server.registerTool('get_weather', {
  description: 'Текущая погода в Москве, Сочи или Алексине из данных сайта.',
  inputSchema: { city: z.enum(['moscow', 'sochi', 'aleksin']).describe('Город: moscow, sochi или aleksin') }, annotations,
}, ({ city }) => result(() => request(`/api/weather?city=${city}`)));
server.registerTool('get_zont', {
  description: 'Последние показания термостата ZONT, включая отметку устаревших данных.', inputSchema: {}, annotations,
}, () => result(() => request('/api/zont')));
server.registerTool('get_site_status', {
  description: 'Проверить доступность сайта и его авторизованного API.', inputSchema: {}, annotations,
}, () => result(async () => {
  const response = await fetch(new URL('/health', base), { signal: AbortSignal.timeout(10000), redirect: 'error' });
  if (!response.ok) throw new Error(`Сайт вернул HTTP ${response.status}`);
  const weather = await request('/api/weather?city=moscow');
  return { status: 'ok', weatherDataTime: weather.time, source: weather.source };
}));
await server.connect(new StdioServerTransport());
