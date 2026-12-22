import { randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdir, appendFile, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const pin = process.env.SITE_PIN || '';
if (!/^\d{4,}$/.test(pin)) throw new Error('SITE_PIN must contain at least 4 digits');
const photos = process.env.PHOTO_DIR || './storage/photos';
const logDir = process.env.LOG_DIR || './storage/logs';
await Promise.all([mkdir(photos, { recursive: true }), mkdir(logDir, { recursive: true })]);
const sessions = new Map(), attempts = new Map();
const maxAge = 12 * 60 * 60 * 1000;
let pendingLogs = Promise.resolve();
export function log(level, message, fields = {}) {
  const line = JSON.stringify({ timestamp: new Date().toISOString(), level: level.toUpperCase(), message, ...fields }) + '\n';
  const trace = level.toLowerCase() === 'trace';
  if (!trace) process.stdout.write(line);
  pendingLogs = pendingLogs.then(() => appendFile(path.join(logDir, trace ? 'trace.log' : 'app.log'), line)).catch(e => process.stderr.write(JSON.stringify({ timestamp: new Date().toISOString(), level: 'ERROR', message: 'Log write failed', error: e.code || 'unknown' }) + '\n'));
}
function json(res, status, data) { res.writeHead(status, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}); res.end(JSON.stringify(data)); }
async function body(req, limit) {
  const chunks = []; let size = 0;
  for await (const chunk of req) { size += chunk.length; if (size > limit) { const e = new Error('Too large'); e.status = 413; throw e; } chunks.push(chunk); }
  return Buffer.concat(chunks);
}
function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return false;
  try { return new URL(origin).host === req.headers.host; } catch { return false; }
}
export async function access(req, res, url) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  const ip = req.socket.remoteAddress || 'unknown';
  if (url.pathname === '/health') { res.writeHead(200); res.end('ok'); return true; }
  if (['/login.html', '/site.css', '/season.js'].includes(url.pathname) && req.method === 'GET') return false;
  if (url.pathname === '/api/login' && req.method === 'POST') {
    if (!sameOrigin(req)) { json(res, 403, {error:'Недопустимый источник запроса'}); return true; }
    const entry = attempts.get(ip) || { count: 0, until: 0 };
    if (entry.until > Date.now()) { json(res, 429, {error:'Слишком много попыток. Попробуйте через 15 минут.'}); return true; }
    if (entry.until && entry.until <= Date.now()) { entry.count = 0; entry.until = 0; }
    let input; try { input = JSON.parse((await body(req, 1024)).toString()).pin; } catch { json(res, 400, {error:'Некорректный запрос'}); return true; }
    const a = Buffer.from(String(input || '')), b = Buffer.from(pin);
    if (a.length !== b.length || !timingSafeEqual(a,b)) {
      entry.count++; if (entry.count >= 5) entry.until = Date.now() + 15 * 60 * 1000;
      attempts.set(ip, entry); log('warn', 'Failed login'); json(res, 401, {error:'Неверный PIN'}); return true;
    }
    attempts.delete(ip); for (const [key, expiry] of sessions) if (expiry < Date.now()) sessions.delete(key);
    const token = randomBytes(32).toString('hex'); sessions.set(token, Date.now() + maxAge);
    res.setHeader('Set-Cookie', `weather_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge/1000}${process.env.COOKIE_SECURE === 'true' ? '; Secure' : ''}`);
    log('info', 'Successful login'); json(res, 200, {ok:true}); return true;
  }
  const token = (req.headers.cookie || '').split(';').map(x => x.trim()).find(x => x.startsWith('weather_session='))?.slice(16);
  if (!token || !sessions.has(token) || sessions.get(token) <= Date.now()) {
    if (token) sessions.delete(token);
    if (url.pathname.startsWith('/api/')) json(res, 401, {error:'Требуется вход'});
    else { res.writeHead(302, {Location:'/login.html'}); res.end(); }
    return true;
  }
  if (!['GET','HEAD'].includes(req.method) && !sameOrigin(req)) { json(res, 403, {error:'Недопустимый источник запроса'}); return true; }
  if (url.pathname === '/api/logout' && req.method === 'POST') { sessions.delete(token); res.setHeader('Set-Cookie','weather_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'); json(res,200,{ok:true}); return true; }
  if (url.pathname === '/api/logs' && req.method === 'GET') {
    try { const data = await readFile(path.join(logDir,'app.log'), 'utf8'); json(res,200,{lines:data.trimEnd().split('\n').slice(-500)}); }
    catch(e) { if (e.code === 'ENOENT') json(res,200,{lines:[]}); else json(res,500,{error:'Не удалось прочитать журнал'}); } return true;
  }
  if (url.pathname === '/api/photos' && req.method === 'GET') { const files = (await readdir(photos)).filter(x => /^[a-f0-9]{32}\.(jpg|png|gif|webp)$/.test(x)).sort().reverse(); json(res,200,{files}); return true; }
  if (url.pathname === '/api/photos' && req.method === 'POST') {
    try {
      const data = await body(req, 10 * 1024 * 1024);
      let ext;
      if (data.subarray(0,3).equals(Buffer.from([0xff,0xd8,0xff]))) ext='jpg';
      else if (data.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) ext='png';
      else if (['GIF87a','GIF89a'].includes(data.subarray(0,6).toString())) ext='gif';
      else if (data.subarray(0,4).toString() === 'RIFF' && data.subarray(8,12).toString() === 'WEBP') ext='webp';
      else { json(res,400,{error:'Поддерживаются JPEG, PNG, GIF и WebP'}); return true; }
      const name = `${randomBytes(16).toString('hex')}.${ext}`; await writeFile(path.join(photos,name),data,{flag:'wx'}); log('info', `Photo uploaded: ${name}`); json(res,201,{name});
    } catch(e) { json(res,e.status || 500,{error:e.status === 413 ? 'Файл больше 10 МБ' : 'Ошибка загрузки'}); } return true;
  }
  const match = url.pathname.match(/^\/uploads\/([a-f0-9]{32}\.(jpg|png|gif|webp))$/);
  if (match && req.method === 'GET') { try { const data = await readFile(path.join(photos,match[1])); const types={jpg:'image/jpeg',png:'image/png',gif:'image/gif',webp:'image/webp'}; res.writeHead(200,{'Content-Type':types[match[1].split('.').pop()]}); res.end(data); } catch { res.writeHead(404); res.end(); } return true; }
  return false;
}
