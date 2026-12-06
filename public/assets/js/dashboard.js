// AYAKA API — dashboard (session protected). All data comes from the backend / Neon PostgreSQL.
import {
  api, errMsg, getMeta, escapeHtml, fmtNum, fmtDate, timeAgo, icons, icon, toast, openModal, confirmModal,
  copyText, setLoading, applyTheme, counter, highlightJson
} from './app.js';
import { loadCatalog, mountPlayground, statusBadge, endpointListHtml, generateCode, LANGS, setStoredKey } from './endpoints.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

const TITLES = {
  overview: 'Overview', 'api-keys': 'API Keys', endpoints: 'Endpoints', usage: 'API Usage', logs: 'Request Logs',
  playground: 'API Playground', docs: 'Documentation', database: 'Database Status', profile: 'Profile', settings: 'Settings'
};

const state = {
  user: null, settings: null, view: 'overview', meta: null,
  charts: {}, pollers: {}, logsPage: 1, playgrounds: new Map(), pgActive: null, epCategory: 'all'
};

/* ------------------------------------------------------------------ */
/*  Session guard                                                      */
/* ------------------------------------------------------------------ */
async function verifySession() {
  const r = await api('/api/auth/me');
  if (r.status === 401) { location.replace(`/login.html?next=${encodeURIComponent('/dashboard.html' + location.hash)}`); return null; }
  if (!r.ok) return undefined; // network / db hiccup: keep current state
  return r.data.data.user;
}

function renderUser() {
  const u = state.user;
  const av = $('[data-avatar]');
  av.innerHTML = u.avatar_url ? `<img src="${escapeHtml(u.avatar_url)}" alt="" referrerpolicy="no-referrer">` : escapeHtml(u.name.trim()[0]?.toUpperCase() || '?');
  $('[data-greeting]').textContent = `Welcome, ${u.name.split(' ')[0]}`;
}

/* ------------------------------------------------------------------ */
/*  Navigation                                                         */
/* ------------------------------------------------------------------ */
function go(view, push = true) {
  if (!TITLES[view]) view = 'overview';
  state.view = view;
  $$('[data-view-panel]').forEach((p) => p.classList.toggle('active', p.dataset.viewPanel === view));
  $$('[data-view]').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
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
  $('[data-key-count]').textContent = `${keys.length} key${keys.length === 1 ? '' : 's'}`;
  if (!keys.length) { wrap.innerHTML = `<div class="empty">${icon('key-round')}You have no API keys yet. Generate one above.</div>`; icons(wrap); return; }
  wrap.innerHTML = `<div class="table-wrap"><table class="table"><thead><tr><th>Name</th><th>Key</th><th>Status</th><th>Requests</th><th>Last used</th><th>Created</th><th>Expires</th><th style="text-align:right">Actions</th></tr></thead><tbody>
    ${keys.map((k) => `<tr data-key="${k.id}">
      <td><b>${escapeHtml(k.name)}</b></td>
      <td class="mono" style="font-size:12.5px">${escapeHtml(k.masked_key)}</td>
      <td>${keyStatusBadge(k)}</td>
      <td class="mono">${fmtNum(k.total_requests)}</td>
      <td class="muted" title="${escapeHtml(fmtDate(k.last_used_at))}">${timeAgo(k.last_used_at)}</td>
      <td class="muted">${fmtDate(k.created_at, { timeStyle: undefined })}</td>
      <td class="muted">${k.expires_at ? fmtDate(k.expires_at, { timeStyle: undefined }) : 'Never'}</td>
      <td><div style="display:flex;gap:6px;justify-content:flex-end;align-items:center">
        ${k.status !== 'revoked' ? `<label class="switch" title="${k.status === 'active' ? 'Deactivate' : 'Activate'}"><input type="checkbox" data-toggle ${k.status === 'active' ? 'checked' : ''} aria-label="Active"><span></span></label>` : ''}
        <button class="btn btn-sm btn-ghost btn-icon" data-rename title="Rename" aria-label="Rename">${icon('pencil')}</button>
        <button class="btn btn-sm btn-ghost btn-icon" data-key-logs title="View logs" aria-label="View logs">${icon('scroll-text')}</button>
        ${k.status !== 'revoked' ? `<button class="btn btn-sm btn-danger" data-revoke>Revoke</button>` : ''}
        <button class="btn btn-sm btn-ghost btn-icon btn-danger" data-delete title="Delete" aria-label="Delete">${icon('trash-2')}</button>
      </div></td></tr>`).join('')}
  </tbody></table></div>`;
  icons(wrap);
  wrap.dataset.keys = JSON.stringify(keys.map((k) => ({ id: k.id, name: k.name })));
}

function showNewKey(key) {
  const m = openModal(`
    <h3>Your new API key</h3>
    <p class="muted" style="margin-bottom:14px">Copy it now. For security, <b style="color:var(--text)">it will never be shown again</b> — only its SHA-256 hash is stored.</p>
    <div class="key-reveal"><span style="flex:1">${escapeHtml(key.key)}</span></div>
    <div class="modal-actions">
      <button class="btn" data-use-pg>${icon('terminal-square')} Use in Playground</button>
      <button class="btn btn-primary" data-copy-key>${icon('copy')} Copy API Key</button>
    </div>
    <div class="modal-actions" style="margin-top:8px"><button class="btn btn-ghost" data-done>I have saved my key</button></div>`, { dismissible: false });
  m.el.querySelector('[data-copy-key]').onclick = () => copyText(key.key, 'API key copied');
  m.el.querySelector('[data-use-pg]').onclick = () => { setStoredKey(key.key); m.close(); toast('Key loaded into the Playground for this tab'); go('playground'); };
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
    await mountPlayground(el, ep, { loggedIn: true });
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
/*  Profile & settings                                                 */
/* ------------------------------------------------------------------ */
function loadProfile() {
  const u = state.user; const f = $('#profile-form');
  f.name.value = u.name; f.email.value = u.email; f.avatar_url.value = u.avatar_url || '';
  $('[data-account]').innerHTML = `
    <dt>User ID</dt><dd class="mono" style="font-size:12.5px">${escapeHtml(u.id)}</dd>
    <dt>Role</dt><dd>${escapeHtml(u.role)}</dd>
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
    const body = { name: f.name.value.trim(), email: f.email.value.trim(), avatar_url: f.avatar_url.value.trim() || null };
    if (body.email === state.user.email) delete body.email;
    setLoading(btn, true, 'Saving…');
    const r = await api('/api/auth/profile', { method: 'PATCH', body });
    setLoading(btn, false);
    if (!r.ok) return toast(errMsg(r), 'error');
    state.user = r.data.data.user; renderUser(); loadProfile(); toast('Profile updated');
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
    const r = await api('/api/auth/change-password', { method: 'POST', body: { current_password: f.current_password.value, new_password: f.new_password.value } });
    setLoading(btn, false);
    if (!r.ok) return toast(errMsg(r), 'error');
    f.reset(); toast(`Password updated · ${r.data.data.other_sessions_revoked} other session(s) signed out`); loadSettings();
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
    const m = openModal(`<h3>Delete account</h3><p class="muted">This permanently deletes your account, API keys and logs. This cannot be undone.</p>
      <form data-f style="margin-top:14px"><div class="field"><label>Password</label><input class="input" type="password" name="pw" required autocomplete="current-password"></div>
      <div class="field"><label>Type <b>DELETE</b> to confirm</label><input class="input" name="confirm" autocomplete="off" required></div>
      <div class="modal-actions"><button type="button" class="btn" data-c>Cancel</button><button class="btn btn-danger" type="submit">Delete account</button></div></form>`);
    m.el.querySelector('[data-c]').onclick = () => m.close();
    m.el.querySelector('[data-f]').onsubmit = async (ev) => {
      ev.preventDefault();
      if (ev.target.confirm.value !== 'DELETE') return toast('Type DELETE to confirm', 'error');
      const r = await api('/api/auth/account', { method: 'DELETE', body: { password: ev.target.pw.value } });
      if (!r.ok) return toast(errMsg(r), 'error');
      location.replace('/');
    };
  });
}

/* ------------------------------------------------------------------ */
/*  Loader map & boot                                                  */
/* ------------------------------------------------------------------ */
const LOADERS = {
  overview: () => loadOverview(), 'api-keys': loadKeys, endpoints: loadEndpoints, usage: loadUsage, logs: () => loadLogs(),
  playground: () => loadPlayground(location.hash.split('/')[1]), docs: loadDocs, database: () => loadDatabase(), profile: loadProfile, settings: loadSettings
};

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
  $('[data-theme-toggle]').addEventListener('click', async () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    api('/api/dashboard/settings', { method: 'PATCH', body: { theme: next } }).then((r) => { if (r.ok) state.settings = r.data.data.settings; });
    if (state.view === 'overview' || state.view === 'usage') LOADERS[state.view]();
  });
  $('[data-logout]').addEventListener('click', async () => {
    if (!(await confirmModal({ title: 'Log out?', message: 'You will be signed out of this device.', confirmText: 'Logout' }))) return;
    await api('/api/auth/logout', { method: 'POST' });
    location.replace('/login.html');
  });
  $('[data-copy-base]')?.addEventListener('click', () => copyText(state.meta.base_url, 'Base URL copied'));
  $('[data-usage-days]').addEventListener('change', () => loadUsage());
  window.addEventListener('hashchange', () => {
    const v = location.hash.slice(1).split('/')[0];
    if (v && v !== state.view) go(v, false);
    else if (v === 'playground') loadPlayground(location.hash.split('/')[1]);
  });
  document.addEventListener('ayaka:request', () => { /* playground request done — overview/logs will pick it up on next poll */ });
}

async function boot() {
  const user = await verifySession();
  if (!user) {
    if (user === undefined) $('#auth-gate').innerHTML = `<div class="empty">${icon('server-crash')}The server could not verify your session. <button class="btn btn-sm" style="margin-top:12px" onclick="location.reload()">Retry</button></div>`;
    icons($('#auth-gate'));
    return;
  }
  state.user = user;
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
  bindShell(); bindKeys(); bindLogs(); bindAccount();
  icons();
  go(location.hash.slice(1).split('/')[0] || 'overview', false);
  // real-time session verification: if the session is revoked elsewhere, leave the dashboard
  setInterval(async () => {
    if (document.visibilityState !== 'visible') return;
    const u = await verifySession();
    if (u === null) notify('Your session has ended', 'error');
  }, 60000);
}

document.addEventListener('DOMContentLoaded', boot);
