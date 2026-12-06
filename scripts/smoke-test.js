// AYAKA API — end-to-end smoke test against a running server.
// Usage: npm test            (defaults to http://localhost:3000)
//        BASE_URL=https://your-app.vercel.app npm test
// Optional admin checks (maintenance mode): SMOKE_ADMIN_LOGIN="OLPI STORE" SMOKE_ADMIN_PASSWORD=... npm test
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
  const username = `smoke.${Date.now().toString(36)}`;
  const reg = await call('/api/auth/register', { method: 'POST', body: { name: 'Smoke Test', email, password, username } });
  check('register creates account + session', reg.status === 201 || reg.status === 200, JSON.stringify(reg.data));

  cookie = '';
  const login = await call('/api/auth/login', { method: 'POST', body: { email, password } });
  check('login succeeds', login.status === 200 && !!cookie, JSON.stringify(login.data));

  cookie = '';
  const byName = await call('/api/auth/login', { method: 'POST', body: { login: username.toUpperCase(), password } });
  check('login with username (case-insensitive)', byName.status === 200 && byName.data?.data?.user?.username === username, JSON.stringify(byName.data));

  const bad = await call('/api/auth/login', { method: 'POST', body: { email, password: 'wrong-password-123' }, headers: { Cookie: '' } });
  check('wrong password rejected', bad.status === 401 || bad.status === 429);

  const me = await call('/api/auth/me');
  check('GET /api/auth/me', me.status === 200 && me.data?.data?.user?.email === email);

  // 1x1 PNG
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const prof = await call('/api/auth/profile', { method: 'PATCH', body: { name: 'Smoke Renamed', bio: 'persisted bio', avatar_data: png } });
  check('profile update with avatar upload', prof.status === 200 && prof.data?.data?.user?.avatar_url?.startsWith('/api/avatars/'), JSON.stringify(prof.data?.error));
  const me2 = await call('/api/auth/me');
  check('profile persisted in database (fresh /me)', me2.data?.data?.user?.name === 'Smoke Renamed' && me2.data?.data?.user?.bio === 'persisted bio');
  const avRes = await fetch(BASE + prof.data?.data?.user?.avatar_url);
  check('avatar served as image/png', avRes.status === 200 && avRes.headers.get('content-type') === 'image/png');
  const badAv = await call('/api/auth/profile', { method: 'PATCH', body: { avatar_data: 'data:image/png;base64,PHN2Zz48L3N2Zz4=' } });
  check('non-image avatar rejected', badAv.status === 400 && badAv.data?.error?.code === 'INVALID_AVATAR');

  const prov = await call('/api/auth/providers');
  check('auth providers endpoint', prov.status === 200 && typeof prov.data?.data?.github?.configured === 'boolean');
  const adm = await call('/api/admin/overview');
  check('admin API forbidden for normal users', adm.status === 403 && adm.data?.error?.code === 'ADMIN_ONLY');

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

  const st = await call('/api/dashboard/statistics?days=7');
  check('statistics computed from request log', st.status === 200 && st.data?.data?.totals?.total >= 3 && st.data?.data?.hourly?.length === 24);

  if (process.env.SMOKE_ADMIN_LOGIN && process.env.SMOKE_ADMIN_PASSWORD) {
    const userCookie = cookie; cookie = '';
    const al = await call('/api/auth/login', { method: 'POST', body: { login: process.env.SMOKE_ADMIN_LOGIN, password: process.env.SMOKE_ADMIN_PASSWORD } });
    check('admin login', al.status === 200 && al.data?.data?.user?.role === 'admin', JSON.stringify(al.data?.error));
    const adminCookie = cookie;
    const before = await call('/api/admin/maintenance');
    const on = await call('/api/admin/maintenance', { method: 'PUT', body: { enabled: true } });
    check('admin enables maintenance', on.status === 200 && on.data?.data?.maintenance?.enabled === true);
    const blocked = await call('/api/v1/youtube/info?url=https://youtu.be/dQw4w9WgXcQ', { headers: { Authorization: `Bearer ${key}`, Cookie: '' } });
    check('non-admin API call → 503 MAINTENANCE_MODE', blocked.status === 503 && blocked.data?.error?.code === 'MAINTENANCE_MODE');
    cookie = userCookie;
    const dash = await call('/api/dashboard/overview');
    check('non-admin dashboard blocked during maintenance', dash.status === 503);
    cookie = adminCookie;
    const adminDash = await call('/api/dashboard/overview');
    check('admin keeps access during maintenance', adminDash.status === 200);
    const off = await call('/api/admin/maintenance', { method: 'PUT', body: { enabled: false, message: before.data?.data?.maintenance?.message || undefined } });
    check('admin disables maintenance', off.status === 200 && off.data?.data?.maintenance?.enabled === false);
    cookie = userCookie;
  }

  const del = await call('/api/auth/account', { method: 'DELETE', body: { password } });
  check('cleanup: account deleted', del.status === 200);

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((err) => { console.error('Smoke test crashed:', err.message); process.exit(1); });
