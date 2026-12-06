// AYAKA API — end-to-end smoke test against a running server.
// Usage: npm test            (defaults to http://localhost:3000)
//        BASE_URL=https://your-app.vercel.app npm test
const BASE = (process.env.BASE_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/$/, '');
let cookie = '';
let passed = 0;
let failed = 0;

async function call(path, { method = 'GET', body, headers = {} } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { Origin: BASE, ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'manual'
  });
  const set = res.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0];
  let data = null;
  try { data = await res.json(); } catch { /* non-json */ }
  return { status: res.status, data };
}

function check(name, cond, info = '') {
  if (cond) { passed++; console.log(`  \u2713 ${name}`); } else { failed++; console.log(`  \u2717 ${name} ${info}`); }
}

async function main() {
  console.log(`AYAKA API smoke test → ${BASE}\n`);

  const h = await call('/api/v1/health');
  check('GET /api/v1/health returns online', h.status === 200 && h.data?.message === 'AYAKA API is online' && h.data?.version === '1.0.0', JSON.stringify(h.data));

  const email = `smoke_${Date.now()}@example.com`;
  const password = 'Sm0ke-test-Passw0rd!';
  const reg = await call('/api/auth/register', { method: 'POST', body: { name: 'Smoke Test', email, password } });
  check('register creates account + session', reg.status === 201 || reg.status === 200, JSON.stringify(reg.data));

  cookie = '';
  const login = await call('/api/auth/login', { method: 'POST', body: { email, password } });
  check('login succeeds', login.status === 200 && !!cookie, JSON.stringify(login.data));

  const bad = await call('/api/auth/login', { method: 'POST', body: { email, password: 'wrong-password-123' }, headers: { Cookie: '' } });
  check('wrong password rejected', bad.status === 401 || bad.status === 429);

  const me = await call('/api/auth/me');
  check('GET /api/auth/me', me.status === 200 && me.data?.data?.user?.email === email);

  const k = await call('/api/keys', { method: 'POST', body: { name: 'smoke key' } });
  const key = k.data?.data?.key?.key;
  check('API key created (ac_live_ format, shown once)', k.status === 201 && /^ac_live_[A-Za-z0-9]{32}$/.test(key || ''), JSON.stringify(k.data));

  const list = await call('/api/keys');
  check('key list never contains plaintext', list.status === 200 && !JSON.stringify(list.data).includes(key));

  const savedCookie = cookie; cookie = '';
  const noKey = await call('/api/v1/youtube/info?url=https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  check('missing API key → 401', noKey.status === 401 && noKey.data?.error?.code === 'MISSING_API_KEY');

  const yt = await call('/api/v1/youtube/info?url=https://www.youtube.com/watch?v=dQw4w9WgXcQ', { headers: { Authorization: `Bearer ${key}` } });
  check('YouTube info (real oEmbed) via Bearer', yt.status === 200 && yt.data?.success === true && !!yt.data?.data?.title, `${yt.status} ${JSON.stringify(yt.data?.error)}`);

  const dl = await call('/api/v1/tiktok/download?url=https://www.tiktok.com/@scout2015/video/6718335390845095173', { headers: { 'X-API-Key': key } });
  check('unconfigured provider → PROVIDER_NOT_CONFIGURED or real result', (dl.status === 503 && dl.data?.error?.code === 'PROVIDER_NOT_CONFIGURED') || dl.status === 200, `${dl.status}`);

  const dom = await call('/api/v1/tiktok/info?url=https://example.com/video', { headers: { 'X-API-Key': key } });
  check('wrong domain rejected', dom.status === 400);

  const ssrf = await call('/api/v1/media/info?url=http://127.0.0.1/admin', { headers: { 'X-API-Key': key } });
  check('SSRF to localhost blocked', ssrf.status === 400 || ssrf.status === 403);

  cookie = savedCookie;
  const logs = await call('/api/dashboard/logs');
  check('requests are logged', logs.status === 200 && logs.data?.data?.items?.length >= 3);
  check('logs contain no API key', !JSON.stringify(logs.data).includes(key));

  const ov = await call('/api/dashboard/overview');
  check('dashboard overview', ov.status === 200 && ov.data?.data?.total_requests >= 3);

  const db = await call('/api/dashboard/database');
  check('database status CONNECTED', db.status === 200 && db.data?.data?.connection === 'CONNECTED');

  const del = await call('/api/auth/account', { method: 'DELETE', body: { password } });
  check('cleanup: account deleted', del.status === 200);

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((err) => { console.error('Smoke test crashed:', err.message); process.exit(1); });
