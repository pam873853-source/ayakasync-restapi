// AYAKA API — dashboard (session protected). All data comes from the backend / Neon PostgreSQL.
import {
  api, errMsg, getMeta, escapeHtml, fmtNum, fmtDate, timeAgo, icons, icon, toast, openModal, confirmModal,
  copyText, setLoading, applyTheme, counter, highlightJson, keychain, moveIndicator, popIcon
} from './app.js';
import { loadCatalog, mountPlayground, statusBadge, endpointListHtml, generateCode, LANGS } from './endpoints.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

const TITLES = {
  overview: 'Overview', 'api-keys': 'API Keys', endpoints: 'Endpoints', usage: 'API Usage', statistics: 'Statistics', logs: 'Request Logs',
  playground: 'API Playground', docs: 'Documentation', database: 'Database Status', profile: 'Profile', settings: 'Settings', admin: 'Admin Panel'
};
const USER_CACHE = 'ayaka-user-cache';

const state = {
  user: null, settings: null, view: 'overview', meta: null,
  charts: {}, pollers: {}, logsPage: 1, playgrounds: new Map(), pgActive: null, epCategory: 'all',
  maintenance: null, providers: {}, adminPage: 1, pendingAvatar: undefined
};

/* ------------------------------------------------------------------ */
/*  Session guard                                                      */
/* ------------------------------------------------------------------ */
async function verifySession() {
  const r = await api('/api/auth/me');
  if (r.status === 401) {
    try { localStorage.removeItem(USER_CACHE); } catch { /* ignore */ }
    location.replace(`/login.html?next=${encodeURIComponent('/dashboard.html' + location.hash)}`); return null;
  }
  if (!r.ok) return undefined; // network / db hiccup: keep current state
  state.maintenance = r.data.data.maintenance || null;
  state.providers = r.data.data.providers || {};
  return r.data.data.user;
}

const avatarHtml = (u) => (u?.avatar_url
  ? `<img src="${escapeHtml(u.avatar_url)}" alt="" referrerpolicy="no-referrer">`
  : escapeHtml((u?.name || '?').trim()[0]?.toUpperCase() || '?'));

// The profile lives in PostgreSQL; this cache only paints it instantly before /api/auth/me answers.
function cacheUser(u) {
  try { localStorage.setItem(USER_CACHE, JSON.stringify({ id: u.id, name: u.name, username: u.username, avatar_url: u.avatar_url, role: u.role })); } catch { /* ignore */ }
}

function renderUser() {
  const u = state.user;
  $('[data-avatar]').innerHTML = avatarHtml(u);
  $('[data-greeting]').textContent = `Welcome, ${u.name.split(' ')[0]}`;
  const isAdmin = u.role === 'admin';
  $$('[data-admin-only]').forEach((el) => el.classList.toggle('hidden', !isAdmin));
  $('[data-sheet-user]').innerHTML = `<div class="avatar">${avatarHtml(u)}</div><div style="min-width:0"><b>${escapeHtml(u.name)}</b>
    <div class="muted" style="font-size:12.5px;overflow:hidden;text-overflow:ellipsis">${u.username ? `@${escapeHtml(u.username)} · ` : ''}${escapeHtml(u.role)}</div></div>`;
  cacheUser(u);
}

/* ------------------------------------------------------------------ */
/*  Maintenance mode                                                   */
/* ------------------------------------------------------------------ */
function applyMaintenance() {
  const m = state.maintenance;
  const on = Boolean(m?.enabled);
  const isAdmin = state.user?.role === 'admin';
  $('[data-admin-maint]').classList.toggle('hidden', !(on && isAdmin));
  $('[data-maint-badge]')?.classList.toggle('hidden', !on);
  const screen = $('[data-maint-screen]');
  const block = on && !isAdmin;
  screen.classList.toggle('hidden', !block);
  $('#app').classList.toggle('hidden', block);
  if (block) {
    $('[data-maint-screen-msg]').textContent = m.message;
    stopPollers();
  }
  return block;
}

/* ------------------------------------------------------------------ */
/*  Navigation                                                         */
/* ------------------------------------------------------------------ */
function go(view, push = true) {
  if (!TITLES[view]) view = 'overview';
  if (view === 'admin' && state.user?.role !== 'admin') { toast('The Admin Panel is only available to administrators', 'error'); view = 'overview'; }
  const changed = state.view !== view;
  state.view = view;
  $$('[data-view-panel]').forEach((p) => p.classList.toggle('active', p.dataset.viewPanel === view));
  $$('[data-view]').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
  closeSheet();
  syncIndicators(changed);
  $('[data-title]').textContent = TITLES[view];
  document.title = `${TITLES[view]} — AYAKA API`;
  if (push && location.hash !== `#${view}`) history.replaceState(null, '', `#${view}`);
  $('#app').classList.remove('mobile-open');
  window.scrollTo({ top: 0 });
  stopPollers();
  LOADERS[view]?.();
}

function setUpdated() { $('[data-updated]').textContent = `Last updated ${new Date().toLocaleTimeString()}`; }

function poll(name, fn, ms) {
  clearInterval(state.pollers[name]);
  state.pollers[name] = setInterval(() => { if (document.visibilityState === 'visible') fn(true); }, ms);
}
function stopPollers() { Object.values(state.pollers).forEach(clearInterval); state.pollers = {}; }

function notify(msg, type) { if (state.settings?.notification_enabled !== false) toast(msg, type); }

/* ------------------------------------------------------------------ */
/*  Charts                                                             */
/* ------------------------------------------------------------------ */
function chartColors() {
  const s = getComputedStyle(document.documentElement);
  return { text: s.getPropertyValue('--muted').trim(), grid: s.getPropertyValue('--border').trim(), main: s.getPropertyValue('--text').trim(), dim: s.getPropertyValue('--dim').trim() };
}
function drawChart(id, config) {
  if (!window.Chart) return;
  const c = chartColors();
  state.charts[id]?.destroy();
  const ctx = document.getElementById(id);
  if (!ctx) return;
  config.options = {
    responsive: true, maintainAspectRatio: false, animation: { duration: 600 },
    interaction: { mode: 'index', intersect: false },
    plugins: { legend: { labels: { color: c.text, boxWidth: 10, boxHeight: 10, font: { family: 'Inter' } } }, tooltip: { backgroundColor: '#151515', borderColor: '#292929', borderWidth: 1, titleColor: '#fff', bodyColor: '#ddd' } },
    scales: {
      x: { grid: { color: c.grid, drawTicks: false }, ticks: { color: c.text, font: { size: 11 } }, border: { display: false }, stacked: config.stacked },
      y: { grid: { color: c.grid, drawTicks: false }, ticks: { color: c.text, precision: 0, font: { size: 11 } }, border: { display: false }, beginAtZero: true, stacked: config.stacked }
    },
    ...(config.options || {})
  };
  state.charts[id] = new window.Chart(ctx, config);
}
const shortDate = (d) => new Date(`${d}T00:00:00`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });

/* ------------------------------------------------------------------ */
/*  Overview                                                           */
/* ------------------------------------------------------------------ */
function requestTable(rows, { clickable = false } = {}) {
  if (!rows.length) return `<div class="empty">${icon('inbox')}No API requests yet. Create a key and call an endpoint, or use the Playground.</div>`;
  return `<div class="table-wrap"><table class="table"><thead><tr><th>Status</th><th>Endpoint</th><th>Source</th><th>Time</th><th>Error</th><th>When</th></tr></thead><tbody>
    ${rows.map((r) => `<tr class="${clickable ? 'clickable' : ''}" ${clickable ? `data-log-id="${r.id}"` : ''}>
      <td><span class="badge ${r.success ? 'badge-ok' : 'badge-err'}"><span class="dot"></span>${r.status_code}</span></td>
      <td><span class="method">${r.method}</span> <span class="mono" style="font-size:12.5px">${escapeHtml(r.route)}</span></td>
      <td class="muted">${r.source === 'playground' ? 'Playground' : escapeHtml(r.key_name || 'Deleted key')}</td>
      <td class="mono">${fmtNum(r.response_time)} ms</td>
      <td class="mono dim" style="font-size:12px">${escapeHtml(r.error_code || '—')}</td>
      <td class="muted" title="${escapeHtml(fmtDate(r.created_at))}">${timeAgo(r.created_at)}</td></tr>`).join('')}
  </tbody></table></div>`;
}

async function loadOverview(silent = false) {
  const [r, u] = await Promise.all([api('/api/dashboard/overview'), api('/api/dashboard/usage?days=14')]);
  if (r.status === 401) return verifySession();
  if (!r.ok) {
    $('[data-db-status]').textContent = 'OFFLINE'; $('[data-db-status]').classList.remove('skeleton');
    if (!silent) toast(errMsg(r), 'error');
    return;
  }
  const d = r.data.data;
  $$('[data-s]').forEach((el) => { el.classList.remove('skeleton'); counter(el, d[el.dataset.s], !silent); });
  $('[data-s="average_response_time"]').dataset.suffix = '';
  $('[data-s-sub="requests_today"]').textContent = `${fmtNum(d.requests_today)} today`;
  $('[data-s-sub="total_api_keys"]').textContent = `${fmtNum(d.total_api_keys)} total keys`;
  $('[data-s-sub="active_endpoints"]').textContent = `${fmtNum(d.active_endpoints)} active on this server`;
  $('[data-s-sub="success_rate"]').textContent = d.total_requests ? `${((d.successful_requests / d.total_requests) * 100).toFixed(1)}% success rate` : 'No requests yet';
  const srv = $('[data-server-status]'); srv.classList.remove('skeleton'); srv.textContent = d.server.status;
  $('[data-server-sub]').textContent = `${d.server.environment} · v${d.server.version} · ${d.server.runtime}`;
  const db = $('[data-db-status]'); db.classList.remove('skeleton'); db.textContent = d.database.status;
  db.style.color = d.database.connected ? '' : 'var(--danger)';
  $('[data-db-sub]').textContent = d.database.connected ? `PostgreSQL · ${d.database.latency_ms} ms latency` : 'Connection failed';
  $('[data-recent]').innerHTML = requestTable(d.recent_requests);
  icons($('[data-recent]'));
  if (u.ok) {
    const s = u.data.data.series;
    drawChart('overview-chart', {
      type: 'line',
      data: {
        labels: s.map((x) => shortDate(x.date)),
        datasets: [
          { label: 'Total', data: s.map((x) => x.total), borderColor: chartColors().main, backgroundColor: 'rgba(255,255,255,.06)', fill: true, tension: .35, pointRadius: 2 },
          { label: 'Failed', data: s.map((x) => x.failed), borderColor: chartColors().dim, borderDash: [4, 4], tension: .35, pointRadius: 0 }
        ]
      },
      options: silent ? { animation: false } : {}
    });
  }
  setUpdated();
  poll('overview', loadOverview, 15000);
}

/* ------------------------------------------------------------------ */
/*  API Keys                                                           */
/* ------------------------------------------------------------------ */
function keyStatusBadge(k) {
  if (k.status === 'revoked') return '<span class="badge badge-err"><span class="dot"></span>Revoked</span>';
  if (k.expired) return '<span class="badge badge-warn"><span class="dot"></span>Expired</span>';
  if (k.status === 'inactive') return '<span class="badge"><span class="dot"></span>Inactive</span>';
  return '<span class="badge badge-ok"><span class="dot"></span>Active</span>';
}

async function loadKeys() {
  const wrap = $('[data-keys]');
  if (!wrap.innerHTML) wrap.innerHTML = '<div class="skeleton sk-block"></div>';
  const r = await api('/api/keys');
  if (!r.ok) { wrap.innerHTML = `<div class="empty">${escapeHtml(errMsg(r))}</div>`; return; }
  const keys = r.data.data.keys;
  keychain.prune(state.user.id, keys.filter((k) => k.status !== 'revoked').map((k) => k.id));
  $('[data-key-count]').textContent = `${keys.length} key${keys.length === 1 ? '' : 's'}`;
  if (!keys.length) { wrap.innerHTML = `<div class="empty">${icon('key-round')}You have no API keys yet. Generate one above.</div>`; icons(wrap); return; }
  wrap.innerHTML = `<div class="table-wrap"><table class="table"><thead><tr><th>Name</th><th>Key</th><th>Status</th><th>Requests</th><th>Last used</th><th>Created</th><th>Expires</th><th style="text-align:right">Actions</th></tr></thead><tbody>
    ${keys.map((k) => `<tr data-key="${k.id}">
      <td><b>${escapeHtml(k.name)}</b>${keychain.get(k.id) ? '<div><span class="badge badge-sm" title="The full key is remembered in this browser for the Playground and code examples">' + icon('bookmark-check') + ' Saved in this browser</span></div>' : ''}</td>
      <td class="mono" style="font-size:12.5px">${escapeHtml(k.masked_key)}${keychain.get(k.id) ? ` <button class="btn btn-sm btn-ghost btn-icon" data-copy-full title="Copy full key (from this browser)" aria-label="Copy full key">${icon('copy')}</button>` : ''}</td>
      <td>${keyStatusBadge(k)}</td>
      <td class="mono">${fmtNum(k.total_requests)}</td>
      <td class="muted" title="${escapeHtml(fmtDate(k.last_used_at))}">${timeAgo(k.last_used_at)}</td>
      <td class="muted">${fmtDate(k.created_at, { timeStyle: undefined })}</td>
      <td class="muted">${k.expires_at ? fmtDate(k.expires_at, { timeStyle: undefined }) : 'Never'}</td>
      <td><div style="display:flex;gap:6px;justify-content:flex-end;align-items:center">
        ${k.status !== 'revoked' ? `<label class="switch" title="${k.status === 'active' ? 'Deactivate' : 'Activate'}"><input type="checkbox" data-toggle ${k.status === 'active' ? 'checked' : ''} aria-label="Active"><span></span></label>` : ''}
        <button class="btn btn-sm btn-ghost btn-icon" data-rename title="Rename" aria-label="Rename">${icon('pencil')}</button>
        <button class="btn btn-sm btn-ghost btn-icon" data-key-logs title="View logs" aria-label="View logs">${icon('scroll-text')}</button>
        ${keychain.get(k.id) ? `<button class="btn btn-sm btn-ghost btn-icon" data-forget title="Forget in this browser" aria-label="Forget in this browser">${icon('bookmark-x')}</button>` : (k.status !== 'revoked' ? `<button class="btn btn-sm btn-ghost btn-icon" data-remember title="Save the full key in this browser" aria-label="Save in this browser">${icon('bookmark-plus')}</button>` : '')}
        ${k.status !== 'revoked' ? `<button class="btn btn-sm btn-danger" data-revoke>Revoke</button>` : ''}
        <button class="btn btn-sm btn-ghost btn-icon btn-danger" data-delete title="Delete" aria-label="Delete">${icon('trash-2')}</button>
      </div></td></tr>`).join('')}
  </tbody></table></div>`;
  icons(wrap);
  wrap.dataset.keys = JSON.stringify(keys.map((k) => ({ id: k.id, name: k.name, prefix: k.key_prefix })));
}

function showNewKey(key) {
  // remembered in this browser by default so the Playground / generated cURL can use the real key
  keychain.save({ id: key.id, name: key.name, key: key.key, user_id: state.user.id });
  const m = openModal(`
    <h3>Your new API key</h3>
    <p class="muted" style="margin-bottom:14px">Copy it now. The server stores <b style="color:var(--text)">only its SHA-256 hash</b> and can never show it again.</p>
    <div class="key-reveal"><span style="flex:1">${escapeHtml(key.key)}</span></div>
    <label class="checkbox" style="margin-top:12px;font-size:13px"><input type="checkbox" data-remember-new checked> Remember this key in this browser (used by the Playground and generated cURL)</label>
    <div class="modal-actions">
      <button class="btn" data-use-pg>${icon('terminal-square')} Use in Playground</button>
      <button class="btn btn-primary" data-copy-key>${icon('copy')} Copy API Key</button>
    </div>
    <div class="modal-actions" style="margin-top:8px"><button class="btn btn-ghost" data-done>I have saved my key</button></div>`, { dismissible: false });
  m.el.querySelector('[data-copy-key]').onclick = () => copyText(key.key, 'API key copied');
  m.el.querySelector('[data-remember-new]').onchange = (e) => {
    if (e.target.checked) keychain.save({ id: key.id, name: key.name, key: key.key, user_id: state.user.id });
    else keychain.remove(key.id);
    loadKeys();
  };
  m.el.querySelector('[data-use-pg]').onclick = () => {
    keychain.save({ id: key.id, name: key.name, key: key.key, user_id: state.user.id });
    try { localStorage.setItem('ayaka-pg-auth', `kc:${key.id}`); } catch { /* ignore */ }
    m.close(); toast('Key selected in the Playground'); go('playground');
  };
  m.el.querySelector('[data-done]').onclick = () => m.close();
}

function bindKeys() {
  $('#create-key-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const name = f.name.value.trim();
    if (!name) { f.name.classList.add('invalid'); toast('Give your key a name', 'error'); return; }
    f.name.classList.remove('invalid');
    const btn = f.querySelector('[type=submit]');
    setLoading(btn, true, 'Generating…');
    const r = await api('/api/keys', { method: 'POST', body: { name, expires_in_days: f.expires.value ? Number(f.expires.value) : null } });
    setLoading(btn, false);
    if (!r.ok) return toast(errMsg(r), 'error');
    f.name.value = '';
    showNewKey(r.data.data.key);
    loadKeys();
  });

  $('[data-keys]').addEventListener('click', async (e) => {
    const row = e.target.closest('[data-key]'); if (!row) return;
    const id = row.dataset.key;
    const name = row.querySelector('b').textContent;
    if (e.target.closest('[data-revoke]')) {
      if (!(await confirmModal({ title: 'Revoke API key?', message: `"${name}" will stop working immediately. Revoked keys cannot be re-activated.`, confirmText: 'Revoke key', danger: true }))) return;
      const r = await api(`/api/keys/${id}/revoke`, { method: 'POST' });
      r.ok ? toast('API key revoked') : toast(errMsg(r), 'error');
      loadKeys();
    } else if (e.target.closest('[data-delete]')) {
      if (!(await confirmModal({ title: 'Delete API key?', message: `"${name}" will be permanently deleted. Existing logs are kept without the key reference.`, confirmText: 'Delete key', danger: true }))) return;
      const r = await api(`/api/keys/${id}`, { method: 'DELETE' });
      r.ok ? toast('API key deleted') : toast(errMsg(r), 'error');
      loadKeys();
    } else if (e.target.closest('[data-rename]')) {
      const m = openModal(`<h3>Rename API key</h3><form data-f><div class="field" style="margin-top:12px"><label>Name</label><input class="input" name="n" maxlength="60" value="${escapeHtml(name)}" required></div>
        <div class="modal-actions"><button type="button" class="btn" data-c>Cancel</button><button class="btn btn-primary" type="submit">Save</button></div></form>`);
      m.el.querySelector('[data-c]').onclick = () => m.close();
      m.el.querySelector('[data-f]').onsubmit = async (ev) => {
        ev.preventDefault();
        const r = await api(`/api/keys/${id}`, { method: 'PATCH', body: { name: ev.target.n.value.trim() } });
        if (!r.ok) return toast(errMsg(r), 'error');
        m.close(); toast('API key renamed'); loadKeys();
      };
    } else if (e.target.closest('[data-copy-full]')) {
      const k = keychain.get(id); if (k) copyText(k.key, 'Full API key copied');
    } else if (e.target.closest('[data-forget]')) {
      keychain.remove(id); toast('Key forgotten in this browser (it still works)'); loadKeys();
    } else if (e.target.closest('[data-remember]')) {
      const m = openModal(`<h3>Save key in this browser</h3><p class="muted">The server only has the hash of "${escapeHtml(name)}". Paste the full key you copied when it was created.</p>
        <form data-f><div class="field" style="margin-top:12px"><label>Full API key</label><input class="input mono" name="k" placeholder="ac_live_…" autocomplete="off" spellcheck="false" required></div>
        <div class="modal-actions"><button type="button" class="btn" data-c>Cancel</button><button class="btn btn-primary" type="submit">Save</button></div></form>`);
      m.el.querySelector('[data-c]').onclick = () => m.close();
      m.el.querySelector('[data-f]').onsubmit = async (ev) => {
        ev.preventDefault();
        const val = ev.target.k.value.trim();
        const keys = JSON.parse($('[data-keys]').dataset.keys || '[]');
        const meta = keys.find((x) => x.id === id);
        if (!/^ac_live_[A-Za-z0-9]{32}$/.test(val) || (meta?.prefix && !val.startsWith(meta.prefix))) return toast('This is not the full key for this entry', 'error');
        keychain.save({ id, name, key: val, user_id: state.user.id });
        m.close(); toast('Key saved in this browser'); loadKeys();
      };
    } else if (e.target.closest('[data-key-logs]')) {
      state.logKeyFilter = id; go('logs');
    }
  });
  $('[data-keys]').addEventListener('change', async (e) => {
    const t = e.target.closest('[data-toggle]'); if (!t) return;
    const id = t.closest('[data-key]').dataset.key;
    const status = t.checked ? 'active' : 'inactive';
    const r = await api(`/api/keys/${id}`, { method: 'PATCH', body: { status } });
    if (!r.ok) { t.checked = !t.checked; return toast(errMsg(r), 'error'); }
    toast(`API key ${status === 'active' ? 'activated' : 'deactivated'}`);
    loadKeys();
  });
}

/* ------------------------------------------------------------------ */
/*  Endpoints                                                          */
/* ------------------------------------------------------------------ */
async function loadEndpoints() {
  let c;
  try { c = await loadCatalog(); } catch (err) { $('[data-ep-list]').innerHTML = `<div class="empty">${escapeHtml(err.message)}</div>`; return; }
  $('[data-ep-summary]').textContent = `${c.total} endpoints · ${c.active} active on this server. Status is computed from real provider configuration.`;
  const cats = $('[data-ep-cats]');
  cats.innerHTML = `<button class="chip" data-cat="all">All</button>${c.categories.map((x) => `<button class="chip" data-cat="${x.id}">${icon(x.icon)} ${escapeHtml(x.label)} <span class="dim">${x.active}/${x.total}</span></button>`).join('')}`;
  const render = () => {
    const s = $('[data-ep-search]').value.toLowerCase();
    $$('[data-cat]', cats).forEach((b) => b.classList.toggle('active', b.dataset.cat === state.epCategory));
    const list = c.endpoints.filter((e) => (state.epCategory === 'all' || e.category === state.epCategory) && (!s || `${e.name} ${e.route}`.toLowerCase().includes(s)));
    $('[data-ep-list]').innerHTML = endpointListHtml(list, null, (e) => `#playground/${e.slug}`);
    icons($('[data-ep-list]'));
  };
  cats.onclick = (e) => { const b = e.target.closest('[data-cat]'); if (b) { state.epCategory = b.dataset.cat; render(); } };
  $('[data-ep-search]').oninput = render;
  icons(cats);
  render();
}

/* ------------------------------------------------------------------ */
/*  Usage                                                              */
/* ------------------------------------------------------------------ */
async function loadUsage() {
  const days = $('[data-usage-days]').value;
  const r = await api(`/api/dashboard/usage?days=${days}`);
  if (!r.ok) return toast(errMsg(r), 'error');
  const d = r.data.data;
  $$('[data-u]').forEach((el) => { el.classList.remove('skeleton'); counter(el, d.totals[el.dataset.u]); });
  drawChart('usage-chart', {
    type: 'bar', stacked: true,
    data: { labels: d.series.map((x) => shortDate(x.date)), datasets: [
      { label: 'Success', data: d.series.map((x) => x.success), backgroundColor: chartColors().main, borderRadius: 4 },
      { label: 'Failed', data: d.series.map((x) => x.failed), backgroundColor: chartColors().dim, borderRadius: 4 }
    ] }
  });
  const be = d.by_endpoint;
  drawChart('endpoint-chart', {
    type: 'bar',
    data: { labels: be.map((x) => x.name), datasets: [{ label: 'Requests', data: be.map((x) => x.total), backgroundColor: chartColors().main, borderRadius: 4 }] },
    options: { indexAxis: 'y', plugins: { legend: { display: false } } }
  });
  $('[data-usage-table]').innerHTML = be.length ? `<div class="table-wrap"><table class="table" style="min-width:0"><thead><tr><th>Endpoint</th><th>Total</th><th>OK</th><th>Failed</th></tr></thead><tbody>
    ${be.map((x) => `<tr><td>${escapeHtml(x.name)}</td><td class="mono">${fmtNum(x.total)}</td><td class="mono">${fmtNum(x.success)}</td><td class="mono">${fmtNum(x.failed)}</td></tr>`).join('')}</tbody></table></div>`
    : `<div class="empty">${icon('chart-bar')}No usage in this period.</div>`;
  icons($('[data-usage-table]'));
  setUpdated();
  poll('usage', loadUsage, 30000);
}

/* ------------------------------------------------------------------ */
/*  Logs                                                               */
/* ------------------------------------------------------------------ */
async function populateEndpointFilter() {
  const sel = $('#log-filters [name=endpoint]');
  if (sel.options.length > 1) return;
  try {
    const c = await loadCatalog();
    sel.insertAdjacentHTML('beforeend', c.endpoints.map((e) => `<option value="${e.slug}">${escapeHtml(e.name)}</option>`).join(''));
  } catch { /* ignore */ }
}

async function loadLogs(silent = false) {
  populateEndpointFilter();
  const f = $('#log-filters');
  const params = new URLSearchParams({ page: state.logsPage, limit: 20 });
  for (const n of ['search', 'endpoint', 'status', 'from', 'to']) if (f[n].value) params.set(n, f[n].value);
  if (state.logKeyFilter) params.set('api_key_id', state.logKeyFilter);
  const wrap = $('[data-logs]');
  if (!silent) wrap.innerHTML = '<div class="skeleton sk-line"></div><div class="skeleton sk-line"></div><div class="skeleton sk-line"></div>';
  const r = await api(`/api/dashboard/logs?${params}`);
  if (!r.ok) { wrap.innerHTML = `<div class="empty">${escapeHtml(errMsg(r))}</div>`; return; }
  const { items, pagination: p } = r.data.data;
  wrap.innerHTML = (state.logKeyFilter ? `<div class="notice" style="margin-bottom:12px;display:flex;justify-content:space-between;align-items:center;gap:8px">Filtered by API key <button class="btn btn-sm" data-clear-key>Clear</button></div>` : '') + requestTable(items, { clickable: true });
  $('[data-pagination]').innerHTML = `<span>${fmtNum(p.total)} request${p.total === 1 ? '' : 's'} · page ${p.page} of ${p.pages}</span>
    <div style="display:flex;gap:6px"><button class="btn btn-sm" data-page="${p.page - 1}" ${p.page <= 1 ? 'disabled' : ''}>${icon('chevron-left')} Prev</button>
    <button class="btn btn-sm" data-page="${p.page + 1}" ${p.page >= p.pages ? 'disabled' : ''}>Next ${icon('chevron-right')}</button></div>`;
  icons(wrap); icons($('[data-pagination]'));
  setUpdated();
  poll('logs', loadLogs, 20000);
}

function bindLogs() {
  const f = $('#log-filters');
  f.addEventListener('submit', (e) => { e.preventDefault(); state.logsPage = 1; loadLogs(); });
  f.addEventListener('reset', () => setTimeout(() => { state.logsPage = 1; state.logKeyFilter = null; loadLogs(); }, 0));
  $('[data-pagination]').addEventListener('click', (e) => { const b = e.target.closest('[data-page]'); if (b && !b.disabled) { state.logsPage = Number(b.dataset.page); loadLogs(); } });
  $('[data-logs]').addEventListener('click', async (e) => {
    if (e.target.closest('[data-clear-key]')) { state.logKeyFilter = null; loadLogs(); return; }
    const row = e.target.closest('[data-log-id]'); if (!row) return;
    const r = await api(`/api/dashboard/logs/${row.dataset.logId}`);
    if (!r.ok) return toast(errMsg(r), 'error');
    const l = r.data.data.log;
    const m = openModal(`<h3>Request detail</h3>
      <dl class="kv" style="margin-top:14px">
        <dt>Request ID</dt><dd class="mono">${escapeHtml(l.request_id)}</dd>
        <dt>Endpoint</dt><dd>${escapeHtml(l.endpoint_name || l.endpoint_slug || '—')}</dd>
        <dt>Route</dt><dd class="mono">${escapeHtml(l.method)} ${escapeHtml(l.route)}</dd>
        <dt>Status</dt><dd>${l.success ? 'Success' : 'Failed'} · HTTP ${l.status_code}</dd>
        <dt>Error code</dt><dd class="mono">${escapeHtml(l.error_code || '—')}</dd>
        <dt>Response time</dt><dd>${fmtNum(l.response_time)} ms</dd>
        <dt>Target host</dt><dd class="mono">${escapeHtml(l.target_host || '—')}</dd>
        <dt>Source</dt><dd>${l.source === 'playground' ? 'Dashboard playground (session)' : `API key ${escapeHtml(l.key_name || '(deleted)')} ${l.key_prefix ? `<span class="mono dim">${escapeHtml(l.key_prefix)}…</span>` : ''}`}</dd>
        <dt>Timestamp</dt><dd>${fmtDate(l.created_at, { timeStyle: 'medium' })}</dd>
      </dl>
      <p class="dim" style="font-size:12px;margin-top:14px">API keys, headers and secrets are never stored in logs.</p>
      <div class="modal-actions"><button class="btn" data-copy>${icon('copy')} Copy request ID</button><button class="btn btn-primary" data-c>Close</button></div>`);
    m.el.querySelector('[data-c]').onclick = () => m.close();
    m.el.querySelector('[data-copy]').onclick = () => copyText(l.request_id, 'Request ID copied');
  });
}

/* ------------------------------------------------------------------ */
/*  Playground                                                         */
/* ------------------------------------------------------------------ */
async function loadPlayground(slug) {
  let c;
  try { c = await loadCatalog(); } catch (err) { $('[data-pg-list]').innerHTML = `<div class="empty">${escapeHtml(err.message)}</div>`; return; }
  const list = $('[data-pg-list]');
  const render = () => {
    const s = $('[data-pg-search]').value.toLowerCase();
    const eps = c.endpoints.filter((e) => !s || `${e.name} ${e.route} ${e.category}`.toLowerCase().includes(s));
    list.innerHTML = endpointListHtml(eps, state.pgActive, (e) => `#playground/${e.slug}`);
    icons(list);
  };
  $('[data-pg-search]').oninput = render;
  const target = slug || state.pgActive || c.endpoints[0].slug;
  await showPlayground(c.endpoints.find((e) => e.slug === target) || c.endpoints[0]);
  render();
}

async function showPlayground(ep) {
  state.pgActive = ep.slug;
  const mount = $('[data-pg-mount]');
  mount.querySelector('.empty')?.remove();
  // one independent form per endpoint — preserved when switching
  for (const [slug, el] of state.playgrounds) el.classList.toggle('hidden', slug !== ep.slug);
  if (!state.playgrounds.has(ep.slug)) {
    const el = document.createElement('div');
    el.dataset.pg = ep.slug;
    mount.appendChild(el);
    state.playgrounds.set(ep.slug, el);
    await mountPlayground(el, ep, { loggedIn: true, userId: state.user.id });
  }
  $$('[data-pg-list] .ep-item').forEach((a) => a.classList.toggle('active', a.dataset.slug === ep.slug));
  if (location.hash !== `#playground/${ep.slug}`) history.replaceState(null, '', `#playground/${ep.slug}`);
}

/* ------------------------------------------------------------------ */
/*  Docs quick reference                                               */
/* ------------------------------------------------------------------ */
async function loadDocs() {
  const meta = state.meta;
  $$('[data-base-url]').forEach((el) => { el.textContent = meta.base_url; });
  const box = $('[data-doc-code]');
  let lang = box.dataset.lang || 'curl';
  const opts = { baseUrl: meta.base_url, route: '/api/v1/youtube/info', targetUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' };
  box.innerHTML = `<div class="tabs">${LANGS.map((l) => `<button class="tab ${l.id === lang ? 'active' : ''}" data-l="${l.id}">${l.label}</button>`).join('')}</div>
    <div class="code"><div class="code-head"><span>${LANGS.find((l) => l.id === lang).label}</span><button class="btn btn-sm btn-ghost" data-cc>${icon('copy')} Copy Code</button></div><pre>${escapeHtml(generateCode(lang, opts))}</pre></div>`;
  icons(box);
  box.onclick = (e) => {
    const t = e.target.closest('[data-l]');
    if (t) { box.dataset.lang = t.dataset.l; loadDocs(); }
    if (e.target.closest('[data-cc]')) copyText(generateCode(lang, opts), 'Code copied');
  };
}

/* ------------------------------------------------------------------ */
/*  Database status                                                    */
/* ------------------------------------------------------------------ */
async function loadDatabase(silent = false) {
  const info = $('[data-db-info]'); const totals = $('[data-db-totals]');
  if (!silent) { info.innerHTML = '<div class="skeleton sk-line"></div><div class="skeleton sk-line"></div><div class="skeleton sk-line"></div>'; totals.innerHTML = info.innerHTML; }
  const r = await api('/api/dashboard/database');
  if (!r.ok) {
    info.innerHTML = `<div class="status-row"><span>Database Status</span><span class="badge badge-err"><span class="dot"></span>UNREACHABLE</span></div><p class="muted" style="margin-top:10px">${escapeHtml(errMsg(r))}</p>`;
    totals.innerHTML = '<div class="empty">Unavailable</div>';
    return;
  }
  const d = r.data.data;
  const ok = d.connection === 'CONNECTED';
  info.innerHTML = `
    <div class="status-row"><span>Neon Connection</span><span class="badge ${ok ? 'badge-ok' : 'badge-err'}"><span class="dot"></span>${d.connection}</span></div>
    <div class="status-row"><span>Database Status</span><b style="${ok ? '' : 'color:var(--danger)'}">${escapeHtml(d.status)}</b></div>
    <div class="status-row"><span>Latency</span><span class="mono">${d.latency_ms != null ? `${d.latency_ms} ms` : '—'}</span></div>
    <div class="status-row"><span>Server</span><span class="mono">${escapeHtml(d.server_version || '—')}</span></div>
    <div class="status-row"><span>Database</span><span class="mono">${escapeHtml(d.database_name || '—')}</span></div>
    <div class="status-row"><span>SSL</span><span>${d.ssl ? 'Enabled' : 'Disabled (local)'}</span></div>
    <div class="status-row"><span>Last Database Check</span><span>${fmtDate(d.last_check, { timeStyle: 'medium' })}</span></div>
    ${d.error ? `<p class="muted" style="margin-top:10px;color:var(--danger)">${escapeHtml(d.error)}</p>` : ''}`;
  totals.innerHTML = d.totals ? `
    <div class="status-row"><span>Total Users</span><b>${fmtNum(d.totals.users)}</b></div>
    <div class="status-row"><span>Total API Keys</span><b>${fmtNum(d.totals.api_keys)}</b></div>
    <div class="status-row"><span>Active API Keys</span><b>${fmtNum(d.totals.active_api_keys)}</b></div>
    <div class="status-row"><span>Total API Requests</span><b>${fmtNum(d.totals.api_requests)}</b></div>
    <div class="status-row"><span>Endpoints</span><b>${fmtNum(d.totals.endpoints)}</b></div>` : '<div class="empty">Totals unavailable while the database is offline.</div>';
  setUpdated();
  poll('database', loadDatabase, 30000);
}

/* ------------------------------------------------------------------ */
/*  Statistics (real aggregates from api_requests)                     */
/* ------------------------------------------------------------------ */
const CATEGORY_LABELS = { tiktok: 'TikTok', instagram: 'Instagram', youtube: 'YouTube', facebook: 'Facebook', twitter: 'Twitter / X', pinterest: 'Pinterest', threads: 'Threads', snackvideo: 'SnackVideo', capcut: 'CapCut', spotify: 'Spotify', soundcloud: 'SoundCloud', utility: 'Utility', Other: 'Other' };
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const GREYS = ['#FFFFFF', '#BDBDBD', '#8A8A8A', '#5E5E5E', '#3F3F3F', '#D9D9D9', '#A3A3A3', '#707070', '#4D4D4D', '#2E2E2E'];

function doughnut(id, labels, values) {
  const empty = !values.some((v) => v > 0);
  const holder = document.querySelector(`[data-empty-for="${id}"]`);
  document.getElementById(id).parentElement.classList.toggle('hidden', empty);
  if (holder) holder.innerHTML = empty ? `<div class="empty" style="padding:28px 10px">${icon('chart-pie')}No requests in this range yet.</div>` : '';
  if (empty) { state.charts[id]?.destroy(); delete state.charts[id]; icons(holder); return; }
  const light = document.documentElement.dataset.theme === 'light';
  const palette = light ? [...GREYS].reverse() : GREYS;
  drawChart(id, {
    type: 'doughnut',
    data: { labels, datasets: [{ data: values, backgroundColor: labels.map((_, i) => palette[i % palette.length]), borderColor: getComputedStyle(document.documentElement).getPropertyValue('--card').trim(), borderWidth: 2 }] },
    options: { cutout: '64%', scales: { x: { display: false }, y: { display: false } }, plugins: { legend: { position: 'bottom', labels: { color: chartColors().text, boxWidth: 10, boxHeight: 10, padding: 12 } } } }
  });
}

function barList(rows, { label, value, total, sub }) {
  if (!rows.length) return `<div class="empty" style="padding:22px 10px">${icon('inbox')}No data in this range yet.</div>`;
  const max = Math.max(...rows.map(value), 1);
  return `<div class="bar-list">${rows.map((r) => `
    <div class="bar-row"><div class="bar-label"><span>${label(r)}</span><b class="mono">${fmtNum(value(r))}</b></div>
    <div class="bar-track"><i style="width:${Math.max(2, (value(r) / max) * 100)}%"></i></div>
    ${sub ? `<div class="dim" style="font-size:11.5px">${sub(r, total)}</div>` : ''}</div>`).join('')}</div>`;
}

async function loadStatistics(silent = false) {
  const days = $('[data-stats-days]').value;
  const r = await api(`/api/dashboard/statistics?days=${days}`);
  if (!r.ok) { if (!silent) toast(errMsg(r), 'error'); return; }
  const d = r.data.data; const t = d.totals;
  const set = (k, v, sub) => { const el = $(`[data-st="${k}"]`); el.classList.remove('skeleton'); el.textContent = v; $(`[data-st-sub="${k}"]`).textContent = sub; };
  set('total', fmtNum(t.total), `${fmtNum(t.success)} ok · ${fmtNum(t.failed)} failed`);
  set('success_rate', t.success_rate === null ? '—' : `${t.success_rate}%`, t.total ? `${t.endpoints_used} endpoint(s) used` : 'no requests yet');
  set('p50_ms', t.total ? `${fmtNum(t.p50_ms)} ms` : '—', t.total ? `avg ${fmtNum(t.avg_ms)} ms` : 'median response time');
  set('p95_ms', t.total ? `${fmtNum(t.p95_ms)} ms` : '—', t.total ? `max ${fmtNum(t.max_ms)} ms` : '95th percentile');

  const c = chartColors();
  drawChart('stats-hourly', {
    type: 'bar', stacked: true,
    data: {
      labels: d.hourly.map((h) => new Date(h.hour).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })),
      datasets: [
        { label: 'Success', data: d.hourly.map((h) => h.success), backgroundColor: c.main, borderRadius: 4, maxBarThickness: 22 },
        { label: 'Failed', data: d.hourly.map((h) => h.failed), backgroundColor: c.dim, borderRadius: 4, maxBarThickness: 22 }
      ]
    }
  });
  doughnut('stats-category', d.by_category.map((x) => CATEGORY_LABELS[x.category] || x.category), d.by_category.map((x) => x.total));
  doughnut('stats-status', d.status_codes.map((x) => `HTTP ${x.status_code}`), d.status_codes.map((x) => x.total));
  const wd = WEEKDAYS.map((_, i) => d.by_weekday.find((x) => x.dow === i + 1)?.total || 0);
  doughnut('stats-weekday', WEEKDAYS, wd);

  const ep = $('[data-stats-endpoints]');
  ep.innerHTML = d.top_endpoints.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>Endpoint</th><th>Requests</th><th>Success</th><th>Avg</th><th>p95</th><th>Last used</th></tr></thead><tbody>
    ${d.top_endpoints.map((x) => `<tr><td><b>${escapeHtml(x.name || x.slug)}</b><div class="dim mono" style="font-size:11.5px">${escapeHtml(x.slug)}</div></td>
      <td class="mono">${fmtNum(x.total)}</td><td>${x.total ? Math.round((x.success / x.total) * 100) : 0}%</td>
      <td class="mono">${fmtNum(x.avg_ms)} ms</td><td class="mono">${fmtNum(x.p95_ms)} ms</td><td class="muted">${timeAgo(x.last_used)}</td></tr>`).join('')}
    </tbody></table></div>` : `<div class="empty">${icon('inbox')}No requests in this range yet. Try an endpoint in the Playground.</div>`;
  $('[data-stats-keys]').innerHTML = barList(d.by_key, { label: (x) => `${escapeHtml(x.name)} <span class="dim mono">${escapeHtml(x.key_prefix)}…</span>`, value: (x) => x.total, sub: (x) => `${x.total ? Math.round((x.success / x.total) * 100) : 0}% success · ${escapeHtml(x.status)}` });
  const srcTotal = d.by_source.reduce((a, x) => a + x.total, 0);
  $('[data-stats-source]').innerHTML = barList(d.by_source, { label: (x) => (x.source === 'api_key' ? 'API key requests' : 'Dashboard playground'), value: (x) => x.total, total: srcTotal, sub: (x, tot) => `${tot ? Math.round((x.total / tot) * 100) : 0}% of requests` });
  $('[data-stats-errors]').innerHTML = barList(d.errors, { label: (x) => `<span class="mono">${escapeHtml(x.error_code)}</span>`, value: (x) => x.total, sub: (x) => `last seen ${timeAgo(x.last_seen)}` });
  icons($('[data-view-panel="statistics"]'));
  setUpdated();
  poll('statistics', loadStatistics, 30000);
}

/* ------------------------------------------------------------------ */
/*  Admin panel                                                        */
/* ------------------------------------------------------------------ */
function renderMaintenanceCard(m) {
  state.maintenance = m;
  const on = m.enabled;
  const badge = $('[data-maint-state]');
  badge.className = `badge ${on ? 'badge-warn' : 'badge-ok'}`;
  badge.innerHTML = `<span class="dot"></span>${on ? 'ON' : 'OFF'}`;
  const btn = $('[data-maint-toggle]');
  btn.classList.toggle('btn-danger', !on);
  btn.classList.toggle('btn-primary', on);
  btn.querySelector('span').textContent = on ? 'Disable maintenance' : 'Enable maintenance';
  $('[data-maint-card]').classList.toggle('is-on', on);
  if (document.activeElement !== $('#maint-msg')) $('#maint-msg').value = m.message || '';
  $('[data-maint-meta]').textContent = m.updated_at ? `Last changed ${timeAgo(m.updated_at)}${m.updated_by ? ` by ${m.updated_by}` : ''}` : '';
  applyMaintenance();
}

async function loadAdmin(silent = false) {
  if (state.user.role !== 'admin') return;
  const r = await api('/api/admin/overview?days=14');
  if (!r.ok) { if (!silent) toast(errMsg(r), 'error'); return; }
  const d = r.data.data; const t = d.totals;
  renderMaintenanceCard(d.maintenance);
  const set = (k, v, sub) => { const el = $(`[data-a="${k}"]`); el.classList.remove('skeleton'); counter(el, v, !silent); $(`[data-a-sub="${k}"]`).textContent = sub; };
  set('users', t.users, `${t.admins} admin · ${t.new_users_7d} new this week · ${t.github_users} via GitHub`);
  set('active_api_keys', t.active_api_keys, `${fmtNum(t.api_keys)} keys total`);
  set('requests_today', t.requests_today, `${fmtNum(t.requests)} all time · avg ${fmtNum(t.avg_ms_7d)} ms (7d)`);
  set('active_endpoints', t.active_endpoints, `of ${t.endpoints} endpoints · ${t.active_sessions} active sessions`);
  const c = chartColors();
  drawChart('admin-chart', {
    type: 'line',
    data: { labels: d.series.map((x) => shortDate(x.date)), datasets: [
      { label: 'Success', data: d.series.map((x) => x.success), borderColor: c.main, backgroundColor: 'transparent', tension: 0.35, pointRadius: 0, borderWidth: 2 },
      { label: 'Failed', data: d.series.map((x) => x.failed), borderColor: c.dim, backgroundColor: 'transparent', tension: 0.35, pointRadius: 0, borderWidth: 2, borderDash: [4, 4] }
    ] }
  });
  $('[data-admin-top]').innerHTML = barList(d.top_users, { label: (x) => `${escapeHtml(x.name)} <span class="dim">${x.username ? '@' + escapeHtml(x.username) : escapeHtml(x.email)}</span>`, value: (x) => x.total });
  icons($('[data-view-panel="admin"]'));
  if (!silent) loadAdminUsers();
  setUpdated();
  poll('admin', loadAdmin, 20000);
}

async function loadAdminUsers() {
  const f = $('[data-admin-filter]');
  const q = new URLSearchParams({ page: state.adminPage, limit: 10 });
  if (f.search.value.trim()) q.set('search', f.search.value.trim());
  if (f.role.value) q.set('role', f.role.value);
  const wrap = $('[data-admin-users]');
  const r = await api(`/api/admin/users?${q}`);
  if (!r.ok) { wrap.innerHTML = `<div class="empty">${escapeHtml(errMsg(r))}</div>`; return; }
  const { items, pagination } = r.data.data;
  $('[data-admin-count]').textContent = `${fmtNum(pagination.total)} user${pagination.total === 1 ? '' : 's'}`;
  wrap.innerHTML = items.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>User</th><th>Login</th><th>Role</th><th>Keys</th><th>Requests</th><th>Last active</th><th>Joined</th><th style="text-align:right">Actions</th></tr></thead><tbody>
    ${items.map((u) => `<tr data-uid="${u.id}" data-uname="${escapeHtml(u.name)}">
      <td><div style="display:flex;gap:10px;align-items:center;min-width:0"><div class="avatar" style="width:30px;height:30px;font-size:12px">${avatarHtml(u)}</div>
        <div style="min-width:0"><b>${escapeHtml(u.name)}</b>${u.id === state.user.id ? ' <span class="badge badge-sm">You</span>' : ''}<div class="dim" style="font-size:12px">${u.username ? '@' + escapeHtml(u.username) + ' · ' : ''}${escapeHtml(u.email)}</div></div></div></td>
      <td class="muted" style="font-size:12.5px">${[u.has_password ? 'Password' : null, u.github_login ? 'GitHub' : null].filter(Boolean).join(' + ')}</td>
      <td><select class="input input-sm" data-role ${u.id === state.user.id ? 'disabled title="You cannot change your own role"' : ''} aria-label="Role"><option value="user" ${u.role === 'user' ? 'selected' : ''}>user</option><option value="admin" ${u.role === 'admin' ? 'selected' : ''}>admin</option></select></td>
      <td class="mono">${fmtNum(u.api_keys)}</td><td class="mono">${fmtNum(u.requests)}</td>
      <td class="muted">${u.last_active ? timeAgo(u.last_active) : '—'}</td><td class="muted">${fmtDate(u.created_at, { timeStyle: undefined })}</td>
      <td><div style="display:flex;gap:6px;justify-content:flex-end">${u.id === state.user.id ? '' : `
        <button class="btn btn-sm btn-ghost btn-icon" data-revoke-user title="Sign out everywhere" aria-label="Sign out everywhere">${icon('log-out')}</button>
        <button class="btn btn-sm btn-ghost btn-icon btn-danger" data-delete-user title="Delete user" aria-label="Delete user">${icon('trash-2')}</button>`}</div></td>
    </tr>`).join('')}</tbody></table></div>` : `<div class="empty">${icon('users')}No users match this filter.</div>`;
  const pages = $('[data-admin-pages]');
  pages.innerHTML = pagination.pages > 1 ? `<button class="btn btn-sm" data-apage="${pagination.page - 1}" ${pagination.page <= 1 ? 'disabled' : ''}>${icon('chevron-left')} Prev</button>
    <span class="muted">Page ${pagination.page} of ${pagination.pages}</span>
    <button class="btn btn-sm" data-apage="${pagination.page + 1}" ${pagination.page >= pagination.pages ? 'disabled' : ''}>Next ${icon('chevron-right')}</button>` : '';
  icons(wrap); icons(pages);
}

function bindAdmin() {
  $('[data-maint-toggle]').addEventListener('click', async (e) => {
    const enable = !state.maintenance?.enabled;
    const message = $('#maint-msg').value.trim() || undefined;
    if (enable && !(await confirmModal({ title: 'Enable maintenance mode?', message: 'All non-admin users will immediately receive 503 MAINTENANCE_MODE on the API and dashboard until you disable it.', confirmText: 'Enable maintenance', danger: true }))) return;
    const btn = e.currentTarget; setLoading(btn, true, enable ? 'Enabling…' : 'Disabling…');
    const r = await api('/api/admin/maintenance', { method: 'PUT', body: { enabled: enable, message } });
    setLoading(btn, false);
    if (!r.ok) return toast(errMsg(r), 'error');
    renderMaintenanceCard(r.data.data.maintenance);
    toast(enable ? 'Maintenance mode enabled' : 'Maintenance mode disabled — AYAKA API is live');
  });
  $('[data-maint-save]').addEventListener('click', async (e) => {
    const message = $('#maint-msg').value.trim();
    if (message.length < 3) return toast('Message must be at least 3 characters', 'error');
    const btn = e.currentTarget; setLoading(btn, true, 'Saving…');
    const r = await api('/api/admin/maintenance', { method: 'PUT', body: { enabled: Boolean(state.maintenance?.enabled), message } });
    setLoading(btn, false);
    if (!r.ok) return toast(errMsg(r), 'error');
    renderMaintenanceCard(r.data.data.maintenance); toast('Maintenance message saved');
  });
  $('[data-admin-filter]').addEventListener('submit', (e) => { e.preventDefault(); state.adminPage = 1; loadAdminUsers(); });
  $('[data-admin-pages]').addEventListener('click', (e) => { const b = e.target.closest('[data-apage]'); if (!b || b.disabled) return; state.adminPage = Number(b.dataset.apage); loadAdminUsers(); });
  const users = $('[data-admin-users]');
  users.addEventListener('change', async (e) => {
    const sel = e.target.closest('[data-role]'); if (!sel) return;
    const row = sel.closest('[data-uid]');
    const role = sel.value;
    if (!(await confirmModal({ title: `Change role to ${role}?`, message: `${row.dataset.uname} will ${role === 'admin' ? 'get full administrator access, including maintenance mode.' : 'lose administrator access.'}`, confirmText: 'Change role', danger: role === 'admin' }))) { sel.value = role === 'admin' ? 'user' : 'admin'; return; }
    const r = await api(`/api/admin/users/${row.dataset.uid}`, { method: 'PATCH', body: { role } });
    if (!r.ok) { sel.value = role === 'admin' ? 'user' : 'admin'; return toast(errMsg(r), 'error'); }
    toast(`Role updated to ${role}`); loadAdmin(true);
  });
  users.addEventListener('click', async (e) => {
    const row = e.target.closest('[data-uid]'); if (!row) return;
    if (e.target.closest('[data-delete-user]')) {
      if (!(await confirmModal({ title: 'Delete user?', message: `${row.dataset.uname}'s account, API keys, sessions and logs will be permanently deleted.`, confirmText: 'Delete user', danger: true, requireText: 'DELETE' }))) return;
      const r = await api(`/api/admin/users/${row.dataset.uid}`, { method: 'DELETE' });
      r.ok ? toast('User deleted') : toast(errMsg(r), 'error');
      loadAdminUsers(); loadAdmin(true);
    } else if (e.target.closest('[data-revoke-user]')) {
      const r = await api(`/api/admin/users/${row.dataset.uid}/revoke-sessions`, { method: 'POST' });
      r.ok ? toast(`${r.data.data.sessions_revoked} session(s) signed out`) : toast(errMsg(r), 'error');
    }
  });
}

/* ------------------------------------------------------------------ */
/*  Profile & settings                                                 */
/* ------------------------------------------------------------------ */
function loadProfile() {
  const u = state.user; const f = $('#profile-form');
  f.name.value = u.name; f.email.value = u.email; f.username.value = u.username || ''; f.bio.value = u.bio || '';
  f.avatar_url.value = u.avatar_url && /^https:/.test(u.avatar_url) ? u.avatar_url : '';
  state.pendingAvatar = undefined;
  $('[data-avatar-preview]').innerHTML = avatarHtml(u);
  $('[data-bio-count]').textContent = `${f.bio.value.length} / 300`;
  $('[data-account]').innerHTML = `
    <dt>User ID</dt><dd class="mono" style="font-size:12.5px">${escapeHtml(u.id)}</dd>
    <dt>Username</dt><dd>${u.username ? '@' + escapeHtml(u.username) : '—'}</dd>
    <dt>Role</dt><dd>${escapeHtml(u.role)}</dd>
    <dt>Sign-in methods</dt><dd>${[u.has_password ? 'Email/username + password' : null, u.github_login ? `GitHub (@${escapeHtml(u.github_login)})` : null].filter(Boolean).join(', ')}</dd>
    <dt>Email verified</dt><dd>${u.email_verified ? 'Yes' : 'No (email verification is not enabled on this server)'}</dd>
    <dt>Member since</dt><dd>${fmtDate(u.created_at)}</dd>
    <dt>API key system</dt><dd>AYAKASYNC</dd>`;
}

async function loadSettings() {
  const [s, sessions] = await Promise.all([api('/api/dashboard/settings'), api('/api/auth/sessions')]);
  if (s.ok) {
    state.settings = s.data.data.settings;
    const p = $('#prefs-form');
    p.theme.value = state.settings.theme;
    p.timezone.value = state.settings.timezone;
    p.notification_enabled.checked = state.settings.notification_enabled;
    $('#key-settings-form').default_key_expiry_days.value = state.settings.default_key_expiry_days ?? '';
  }
  renderSecurity();
  $$('[data-rate-limit]').forEach((el) => { el.textContent = state.meta.rate_limit_per_minute; });
  $$('[data-max-keys]').forEach((el) => { el.textContent = state.meta.max_keys_per_user; });
  const w = $('[data-sessions]');
  if (!sessions.ok) { w.innerHTML = `<div class="empty">${escapeHtml(errMsg(sessions))}</div>`; return; }
  w.innerHTML = sessions.data.data.sessions.map((x) => `
    <div class="status-row" data-session="${x.id}">
      <div style="min-width:0"><div style="font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:320px" title="${escapeHtml(x.user_agent || '')}">${escapeHtml(describeUa(x.user_agent))} ${x.current ? '<span class="badge badge-ok" style="margin-left:6px"><span class="dot"></span>This device</span>' : ''}</div>
      <div class="dim" style="font-size:12px">${escapeHtml(x.ip_address || '')} · active ${timeAgo(x.last_activity)} · expires ${fmtDate(x.expires_at, { timeStyle: undefined })}</div></div>
      ${x.current ? '' : `<button class="btn btn-sm" data-revoke-session>Revoke</button>`}
    </div>`).join('');
}

function renderSecurity() {
  const u = state.user;
  const pf = $('#password-form');
  $('[data-pw-title]').textContent = u.has_password ? 'Change Password' : 'Set a Password';
  $('[data-pw-note]').classList.toggle('hidden', u.has_password);
  $('[data-current-pw]').classList.toggle('hidden', !u.has_password);
  pf.current_password.required = u.has_password;
  const status = $('[data-gh-status]'); const action = $('[data-gh-action]');
  if (u.github_login) {
    status.innerHTML = `Connected as <b>@${escapeHtml(u.github_login)}</b>`;
    action.innerHTML = `<button class="btn btn-sm" data-gh-unlink ${u.has_password ? '' : 'disabled title="Set a password first"'}>${icon('unlink')} Disconnect</button>`;
  } else if (state.providers.github) {
    status.textContent = 'Not connected. Connect to log in with GitHub.';
    action.innerHTML = `<a class="btn btn-sm btn-github" href="/api/auth/github?mode=link">${icon('github')} Connect</a>`;
  } else {
    status.textContent = 'GitHub login is not configured on this server (GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET).';
    action.innerHTML = '';
  }
  icons(action);
}

// Crops to a centred square and resizes to 256×256 in the browser before upload.
function resizeAvatar(file) {
  return new Promise((resolve, reject) => {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return reject(new Error('Choose a PNG, JPEG or WebP image'));
    if (file.size > 10 * 1024 * 1024) return reject(new Error('Image is larger than 10 MB'));
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const side = Math.min(img.naturalWidth, img.naturalHeight);
      const canvas = document.createElement('canvas'); canvas.width = 256; canvas.height = 256;
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, 256, 256);
      URL.revokeObjectURL(url);
      let data = canvas.toDataURL('image/webp', 0.86);
      if (!data.startsWith('data:image/webp')) data = canvas.toDataURL('image/jpeg', 0.86);
      resolve(data);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('This image could not be read')); };
    img.src = url;
  });
}

function describeUa(ua = '') {
  const b = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : /curl/i.test(ua) ? 'curl' : 'Browser';
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'Unknown OS';
  return `${b} on ${os}`;
}

function fillTimezones() {
  const sel = $('#st-tz');
  let zones = [];
  try { zones = Intl.supportedValuesOf('timeZone'); } catch { zones = ['UTC', 'Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura', 'Asia/Singapore', 'Europe/London', 'America/New_York']; }
  if (!zones.includes('UTC')) zones.unshift('UTC');
  sel.innerHTML = zones.map((z) => `<option value="${z}">${z}</option>`).join('');
}

async function saveSettings(body, okMsg) {
  const r = await api('/api/dashboard/settings', { method: 'PATCH', body });
  if (!r.ok) { toast(errMsg(r), 'error'); return false; }
  state.settings = r.data.data.settings;
  window.AYAKA_TZ = state.settings.timezone;
  applyTheme(state.settings.theme);
  toast(okMsg);
  return true;
}

function bindAccount() {
  $('#profile-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.currentTarget; const btn = f.querySelector('[type=submit]');
    const body = { name: f.name.value.trim(), email: f.email.value.trim(), username: f.username.value.trim() || null, bio: f.bio.value.trim() || null };
    if (body.email === state.user.email) delete body.email;
    if (body.username && !/^[A-Za-z0-9][A-Za-z0-9 _.-]{1,38}[A-Za-z0-9]$/.test(body.username)) { f.username.classList.add('invalid'); return toast('Username must be 3-40 letters, numbers, spaces, "_", "." or "-"', 'error'); }
    f.username.classList.remove('invalid');
    const typedUrl = f.avatar_url.value.trim();
    const currentHttps = state.user.avatar_url && /^https:/.test(state.user.avatar_url) ? state.user.avatar_url : '';
    if (state.pendingAvatar === null) body.remove_avatar = true;
    else if (state.pendingAvatar) body.avatar_data = state.pendingAvatar;
    else if (typedUrl !== currentHttps) { if (typedUrl) body.avatar_url = typedUrl; else body.remove_avatar = true; }
    setLoading(btn, true, 'Saving…');
    const r = await api('/api/auth/profile', { method: 'PATCH', body });
    setLoading(btn, false);
    if (!r.ok) return toast(errMsg(r), 'error');
    state.user = r.data.data.user; renderUser(); loadProfile(); toast('Profile saved permanently');
  });
  $('#pf-bio').addEventListener('input', (e) => { $('[data-bio-count]').textContent = `${e.target.value.length} / 300`; });
  $('[data-avatar-file]').addEventListener('change', async (e) => {
    const file = e.target.files?.[0]; e.target.value = '';
    if (!file) return;
    try {
      state.pendingAvatar = await resizeAvatar(file);
      $('[data-avatar-preview]').innerHTML = `<img src="${state.pendingAvatar}" alt="New profile photo">`;
      $('[data-avatar-preview]').classList.add('pop');
      setTimeout(() => $('[data-avatar-preview]').classList.remove('pop'), 500);
      toast('Photo ready — click "Save profile" to keep it');
    } catch (err) { toast(err.message, 'error'); }
  });
  $('[data-avatar-remove]').addEventListener('click', () => {
    state.pendingAvatar = null; $('#profile-form').avatar_url.value = '';
    $('[data-avatar-preview]').innerHTML = avatarHtml({ name: state.user.name });
    toast('Photo will be removed when you save');
  });
  $('[data-gh-action]').addEventListener('click', async (e) => {
    if (!e.target.closest('[data-gh-unlink]')) return;
    if (!(await confirmModal({ title: 'Disconnect GitHub?', message: 'You will no longer be able to log in with GitHub until you connect it again.', confirmText: 'Disconnect' }))) return;
    const r = await api('/api/auth/github', { method: 'DELETE' });
    if (!r.ok) return toast(errMsg(r), 'error');
    state.user = r.data.data.user; renderSecurity(); toast('GitHub disconnected');
  });
  $('#prefs-form').addEventListener('submit', async (e) => {
    e.preventDefault(); const f = e.currentTarget;
    await saveSettings({ theme: f.theme.value, timezone: f.timezone.value, notification_enabled: f.notification_enabled.checked }, 'Preferences saved');
  });
  $('#key-settings-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = e.currentTarget.default_key_expiry_days.value;
    if (await saveSettings({ default_key_expiry_days: v ? Number(v) : null }, 'API key settings saved')) $('#create-key-form').expires.value = v;
  });
  $('#password-form').addEventListener('submit', async (e) => {
    e.preventDefault(); const f = e.currentTarget;
    if (f.new_password.value !== f.confirm.value) return toast('New passwords do not match', 'error');
    const btn = f.querySelector('[type=submit]'); setLoading(btn, true, 'Updating…');
    const r = await api('/api/auth/change-password', { method: 'POST', body: { current_password: f.current_password.value || undefined, new_password: f.new_password.value } });
    setLoading(btn, false);
    if (!r.ok) return toast(errMsg(r), 'error');
    f.reset();
    if (r.data.data.password_set) state.user = { ...state.user, has_password: true };
    toast(`${r.data.data.password_set ? 'Password set' : 'Password updated'} · ${r.data.data.other_sessions_revoked} other session(s) signed out`); loadSettings();
  });
  $('[data-sessions]').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-revoke-session]'); if (!b) return;
    const id = b.closest('[data-session]').dataset.session;
    const r = await api(`/api/auth/sessions/${id}`, { method: 'DELETE' });
    r.ok ? toast('Session revoked') : toast(errMsg(r), 'error');
    loadSettings();
  });
  $('[data-logout-all]').addEventListener('click', async () => {
    if (!(await confirmModal({ title: 'Log out of all devices?', message: 'Every session, including this one, will be signed out.', confirmText: 'Logout all', danger: true }))) return;
    const r = await api('/api/auth/logout-all', { method: 'POST' });
    if (!r.ok) return toast(errMsg(r), 'error');
    location.replace('/login.html');
  });
  $('[data-delete-account]').addEventListener('click', () => {
    const needPw = state.user.has_password;
    const m = openModal(`<h3>Delete account</h3><p class="muted">This permanently deletes your account, API keys and logs. This cannot be undone.</p>
      <form data-f style="margin-top:14px">${needPw ? '<div class="field"><label>Password</label><input class="input" type="password" name="pw" required autocomplete="current-password"></div>' : ''}
      <div class="field"><label>Type <b>DELETE</b> to confirm</label><input class="input" name="confirm" autocomplete="off" required></div>
      <div class="modal-actions"><button type="button" class="btn" data-c>Cancel</button><button class="btn btn-danger" type="submit">Delete account</button></div></form>`);
    m.el.querySelector('[data-c]').onclick = () => m.close();
    m.el.querySelector('[data-f]').onsubmit = async (ev) => {
      ev.preventDefault();
      if (ev.target.confirm.value !== 'DELETE') return toast('Type DELETE to confirm', 'error');
      const r = await api('/api/auth/account', { method: 'DELETE', body: { password: ev.target.pw?.value, confirm: ev.target.confirm.value } });
      if (!r.ok) return toast(errMsg(r), 'error');
      try { localStorage.removeItem(USER_CACHE); } catch { /* ignore */ }
      keychain.prune(state.user.id, []);
      location.replace('/');
    };
  });
}

/* ------------------------------------------------------------------ */
/*  Loader map & boot                                                  */
/* ------------------------------------------------------------------ */
const LOADERS = {
  overview: () => loadOverview(), 'api-keys': loadKeys, endpoints: loadEndpoints, usage: loadUsage, logs: () => loadLogs(),
  playground: () => loadPlayground(location.hash.split('/')[1]), docs: loadDocs, database: () => loadDatabase(), profile: loadProfile, settings: loadSettings,
  statistics: () => loadStatistics(), admin: () => loadAdmin()
};

/* ------------------------------------------------------------------ */
/*  Mobile menu sheet + sliding indicators                             */
/* ------------------------------------------------------------------ */
function openSheet() {
  $('#app').classList.add('sheet-open');
  $('[data-open-sheet]').setAttribute('aria-expanded', 'true');
  $('[data-sheet] .sheet-item')?.focus({ preventScroll: true });
}
function closeSheet() {
  $('#app')?.classList.remove('sheet-open');
  $('[data-open-sheet]')?.setAttribute('aria-expanded', 'false');
}
function syncIndicators(animateIcon = false) {
  const side = $('.side-nav');
  const sideActive = side.querySelector(`.side-link.active`);
  moveIndicator(side, sideActive);
  const bottom = $('.bottom-nav');
  const bActive = bottom.querySelector(`button.active`);
  bottom.classList.toggle('none-active', !bActive);
  moveIndicator(bottom, bActive);
  if (animateIcon) { popIcon(sideActive); popIcon(bActive); }
}

function bindShell() {
  document.addEventListener('click', (e) => {
    const v = e.target.closest('[data-view]');
    if (v) { e.preventDefault(); go(v.dataset.view); return; }
    const g = e.target.closest('[data-goto]');
    if (g) { go(g.dataset.goto); return; }
    const pgLink = e.target.closest('a[href^="#playground/"]');
    if (pgLink) {
      e.preventDefault();
      const slug = pgLink.getAttribute('href').split('/')[1];
      if (state.view !== 'playground') { history.replaceState(null, '', `#playground/${slug}`); go('playground', false); }
      else loadCatalog().then((c) => showPlayground(c.endpoints.find((x) => x.slug === slug)));
    }
  });
  const app = $('#app');
  const collapseBtn = $('[data-collapse]');
  const setCollapsed = (c) => {
    app.classList.toggle('collapsed', c);
    collapseBtn.innerHTML = `<i data-lucide="${c ? 'panel-left-open' : 'panel-left-close'}"></i><span class="side-text">${c ? 'Expand' : 'Collapse'}</span>`;
    collapseBtn.title = c ? 'Expand sidebar' : 'Collapse sidebar';
    icons(collapseBtn);
    try { localStorage.setItem('ayaka-sidebar', c ? '1' : '0'); } catch { /* ignore */ }
  };
  let initial = false;
  try { initial = localStorage.getItem('ayaka-sidebar') === '1'; } catch { /* ignore */ }
  setCollapsed(initial);
  collapseBtn.addEventListener('click', () => setCollapsed(!app.classList.contains('collapsed')));
  $('[data-mobile-menu]').addEventListener('click', () => app.classList.toggle('mobile-open'));
  $('[data-scrim]').addEventListener('click', () => app.classList.remove('mobile-open'));
  $('[data-refresh]').addEventListener('click', (e) => {
    const b = e.currentTarget; b.querySelector('svg')?.animate([{ transform: 'rotate(0)' }, { transform: 'rotate(360deg)' }], { duration: 600 });
    if (state.view === 'endpoints' || state.view === 'playground') loadCatalog(true);
    LOADERS[state.view]?.();
  });
  // Theme switcher (System / Dark / Light): persist the preference to user_settings.
  window.addEventListener('ayaka:theme-pref', (e) => {
    const pref = e.detail.pref;
    if (state.settings) state.settings.theme = pref;
    const sel = $('#st-theme'); if (sel) sel.value = pref;
    api('/api/dashboard/settings', { method: 'PATCH', body: { theme: pref } }).then((r) => {
      if (r.ok) state.settings = r.data.data.settings; else toast(errMsg(r), 'error');
    });
  });
  // Resolved colours changed (manual switch or OS change in System mode) → redraw charts.
  window.addEventListener('ayaka:theme', () => {
    if (['overview', 'usage', 'statistics', 'admin'].includes(state.view)) LOADERS[state.view]();
  });
  document.addEventListener('click', async (e) => {
    if (!e.target.closest('[data-logout]')) return;
    if (!(await confirmModal({ title: 'Log out?', message: 'You will be signed out of this device.', confirmText: 'Logout' }))) return;
    await api('/api/auth/logout', { method: 'POST' });
    try { localStorage.removeItem(USER_CACHE); } catch { /* ignore */ }
    location.replace('/login.html');
  });
  $('[data-open-sheet]').addEventListener('click', () => ($('#app').classList.contains('sheet-open') ? closeSheet() : openSheet()));
  $('[data-sheet-scrim]').addEventListener('click', closeSheet);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });
  $('[data-stats-days]').addEventListener('change', () => loadStatistics());
  $('[data-maint-retry]').addEventListener('click', checkMaintenance);
  window.addEventListener('resize', () => syncIndicators(), { passive: true });
  if ('ResizeObserver' in window) {
    const ro = new ResizeObserver(() => syncIndicators());
    ro.observe($('.side-nav'));
    $$('.side-nav > .side-link, .side-nav > .side-label').forEach((el) => ro.observe(el));
  }
  document.fonts?.ready.then(() => syncIndicators());
  $('.side-nav').addEventListener('scroll', () => syncIndicators(), { passive: true });
  $('[data-copy-base]')?.addEventListener('click', () => copyText(state.meta.base_url, 'Base URL copied'));
  $('[data-usage-days]').addEventListener('change', () => loadUsage());
  window.addEventListener('hashchange', () => {
    const v = location.hash.slice(1).split('/')[0];
    if (v && v !== state.view) go(v, false);
    else if (v === 'playground') loadPlayground(location.hash.split('/')[1]);
  });
  document.addEventListener('ayaka:request', () => { /* playground request done — overview/logs will pick it up on next poll */ });
}

async function checkMaintenance() {
  const u = await verifySession();
  if (!u) return;
  state.user = u;
  const wasBlocked = !$('[data-maint-screen]').classList.contains('hidden');
  const blocked = applyMaintenance();
  if (wasBlocked && !blocked) location.reload(); // maintenance finished: load the full dashboard
}

function paintCachedUser() {
  // instant, flicker-free header from the last known profile (verified right after)
  try {
    const c = JSON.parse(localStorage.getItem(USER_CACHE) || 'null');
    if (c?.name) { $('[data-avatar]').innerHTML = avatarHtml(c); $('[data-greeting]').textContent = `Welcome, ${c.name.split(' ')[0]}`; }
  } catch { /* ignore */ }
}

function showOAuthResult() {
  const p = new URLSearchParams(location.search);
  const msgs = {
    GITHUB_IN_USE: 'This GitHub account is already connected to another AYAKA account.',
    GITHUB_NOT_CONFIGURED: 'GitHub login is not configured on this server.',
    GITHUB_ACCESS_DENIED: 'GitHub authorization was cancelled.',
    GITHUB_STATE_INVALID: 'The GitHub request expired. Please try again.'
  };
  if (p.get('github') === 'connected') toast('GitHub connected');
  if (p.get('welcome') === 'github') toast('Account created with GitHub — generate your first API key');
  if (p.get('github_error')) toast(msgs[p.get('github_error')] || 'GitHub could not be connected', 'error', 6000);
  if ([...p.keys()].length) history.replaceState(null, '', location.pathname + location.hash);
}

async function boot() {
  paintCachedUser();
  const user = await verifySession();
  if (!user) {
    if (user === undefined) {
      $('#auth-gate').innerHTML = `<div class="empty">${icon('server-crash')}The server could not verify your session. <button class="btn btn-sm" style="margin-top:12px" data-retry>Retry</button></div>`;
      $('#auth-gate [data-retry]').addEventListener('click', () => location.reload());
    }
    icons($('#auth-gate'));
    return;
  }
  state.user = user;
  if (state.maintenance?.enabled && user.role !== 'admin') {
    $('#auth-gate').remove();
    bindShell();
    icons();
    applyMaintenance();
    setInterval(() => { if (document.visibilityState === 'visible') checkMaintenance(); }, 30000);
    return;
  }
  state.meta = await getMeta();
  const s = await api('/api/dashboard/settings');
  if (s.ok) {
    state.settings = s.data.data.settings;
    window.AYAKA_TZ = state.settings.timezone;
    applyTheme(state.settings.theme);
    if (state.settings.default_key_expiry_days) $('#create-key-form').expires.value = String(state.settings.default_key_expiry_days);
  }
  $('#auth-gate').remove();
  $('#app').classList.remove('hidden');
  fillTimezones();
  renderUser();
  bindShell(); bindKeys(); bindLogs(); bindAccount(); bindAdmin();
  icons();
  applyMaintenance();
  showOAuthResult();
  state.view = null;
  go(location.hash.slice(1).split('/')[0] || 'overview', false);
  requestAnimationFrame(() => syncIndicators());
  // real-time session + maintenance verification
  setInterval(async () => {
    if (document.visibilityState !== 'visible') return;
    const before = state.maintenance?.enabled;
    const u = await verifySession();
    if (u === null) { notify('Your session has ended', 'error'); return; }
    if (u) {
      const roleChanged = u.role !== state.user.role;
      state.user = { ...state.user, ...u };
      if (roleChanged) { renderUser(); if (state.view === 'admin' && u.role !== 'admin') go('overview'); }
      if (before !== state.maintenance?.enabled) { applyMaintenance(); if (state.user.role === 'admin' && state.maintenance?.enabled) notify('Maintenance mode is ON'); }
    }
  }, 30000);
}

document.addEventListener('DOMContentLoaded', boot);
