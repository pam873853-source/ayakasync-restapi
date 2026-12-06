// AYAKA API — shared front-end utilities (ES module).
// Every number shown in the UI comes from the backend; nothing here fabricates data.

/* ------------------------------------------------------------------ */
/*  HTTP                                                               */
/* ------------------------------------------------------------------ */
export async function api(path, { method = 'GET', body, headers = {} } = {}) {
  const started = performance.now();
  let res;
  try {
    res = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: { Accept: 'application/json', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
  } catch {
    return { ok: false, status: 0, time: Math.round(performance.now() - started), data: { success: false, error: { code: 'NETWORK_ERROR', message: 'Network error — the server could not be reached' } } };
  }
  let data = null;
  const text = await res.text();
  try { data = text ? JSON.parse(text) : null; } catch { data = { success: false, error: { code: 'INVALID_RESPONSE', message: text.slice(0, 200) } }; }
  return { ok: res.ok, status: res.status, time: Math.round(performance.now() - started), data, headers: res.headers };
}

export const errMsg = (r) => r?.data?.error?.message || `Request failed (HTTP ${r?.status ?? '?'})`;

let metaPromise = null;
export function getMeta() {
  if (!metaPromise) metaPromise = api('/api/v1/meta').then((r) => (r.ok ? r.data.data : { base_url: location.origin, api_base: `${location.origin}/api/v1` }));
  return metaPromise;
}

/* ------------------------------------------------------------------ */
/*  Formatting                                                         */
/* ------------------------------------------------------------------ */
export const escapeHtml = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const fmtNum = (n) => (n === null || n === undefined || Number.isNaN(Number(n)) ? '—' : new Intl.NumberFormat('en-US').format(Number(n)));
export function fmtDate(v, opts = {}) {
  if (!v) return '—';
  const tz = window.AYAKA_TZ || undefined;
  try { return new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: tz, ...opts }).format(new Date(v)); } catch { return new Date(v).toLocaleString(); }
}
export function timeAgo(v) {
  if (!v) return 'never';
  const s = Math.round((Date.now() - new Date(v).getTime()) / 1000);
  if (s < 5) return 'just now';
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

export function highlightJson(value) {
  const json = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  return escapeHtml(json).replace(/(&quot;(?:\\u[a-fA-F0-9]{4}|\\[^u]|[^\\&]|&(?!quot;))*?&quot;)(\s*:)?|\b(true|false)\b|\bnull\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g, (m, str, colon, bool) => {
    if (str) return colon ? `<span class="tok-key">${str}</span>${colon}` : `<span class="tok-str">${str}</span>`;
    if (bool) return `<span class="tok-bool">${m}</span>`;
    if (m === 'null') return `<span class="tok-null">${m}</span>`;
    return `<span class="tok-num">${m}</span>`;
  });
}

/* ------------------------------------------------------------------ */
/*  Icons                                                              */
/* ------------------------------------------------------------------ */
export function icons(root) {
  if (window.lucide?.createIcons) window.lucide.createIcons({ attrs: { 'stroke-width': 1.8 }, ...(root ? { root } : {}) });
}
export const icon = (name, extra = '') => `<i data-lucide="${name}" ${extra}></i>`;

/* ------------------------------------------------------------------ */
/*  Toasts / modals / clipboard                                        */
/* ------------------------------------------------------------------ */
function toastStack() {
  let s = document.querySelector('.toast-stack');
  if (!s) { s = document.createElement('div'); s.className = 'toast-stack'; s.setAttribute('aria-live', 'polite'); document.body.appendChild(s); }
  return s;
}
export function toast(message, type = 'success', ms = 3600) {
  const t = document.createElement('div');
  t.className = `toast ${type}`;
  t.setAttribute('role', type === 'error' ? 'alert' : 'status');
  t.innerHTML = `${icon(type === 'error' ? 'circle-alert' : type === 'info' ? 'info' : 'circle-check')}<div>${escapeHtml(message)}</div>`;
  toastStack().appendChild(t);
  icons(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 260); }, ms);
}

export function openModal(innerHtml, { onClose, dismissible = true } = {}) {
  const back = document.createElement('div');
  back.className = 'modal-backdrop';
  back.innerHTML = `<div class="modal" role="dialog" aria-modal="true">${innerHtml}</div>`;
  document.body.appendChild(back);
  const prevFocus = document.activeElement;
  requestAnimationFrame(() => back.classList.add('show'));
  icons(back);
  const close = (result) => {
    back.classList.remove('show');
    document.removeEventListener('keydown', onKey);
    setTimeout(() => back.remove(), 230);
    prevFocus?.focus?.();
    onClose?.(result);
  };
  const onKey = (e) => { if (e.key === 'Escape' && dismissible) close(false); };
  document.addEventListener('keydown', onKey);
  back.addEventListener('mousedown', (e) => { if (e.target === back && dismissible) close(false); });
  setTimeout(() => back.querySelector('input, button.btn-primary, button')?.focus(), 60);
  return { el: back.querySelector('.modal'), close };
}

export function confirmModal({ title, message, confirmText = 'Confirm', danger = false, requireText = null }) {
  return new Promise((resolve) => {
    const m = openModal(`
      <h3>${escapeHtml(title)}</h3>
      <p class="muted">${escapeHtml(message)}</p>
      ${requireText ? `<div class="field" style="margin-top:16px"><label>Type <b>${escapeHtml(requireText)}</b> to confirm</label><input class="input" data-confirm-input autocomplete="off"></div>` : ''}
      <div class="modal-actions">
        <button class="btn" data-cancel>Cancel</button>
        <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-ok ${requireText ? 'disabled' : ''}>${escapeHtml(confirmText)}</button>
      </div>`, { onClose: (r) => resolve(Boolean(r)) });
    const ok = m.el.querySelector('[data-ok]');
    m.el.querySelector('[data-cancel]').onclick = () => m.close(false);
    ok.onclick = () => m.close(true);
    const inp = m.el.querySelector('[data-confirm-input]');
    if (inp) inp.oninput = () => { ok.disabled = inp.value.trim() !== requireText; };
  });
}

export async function copyText(text, label = 'Copied to clipboard') {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch { toast('Copy failed — please copy manually', 'error'); ta.remove(); return false; }
    ta.remove();
  }
  toast(label);
  return true;
}

export function setLoading(btn, loading, text) {
  if (!btn) return;
  if (loading) {
    btn.dataset.label = btn.innerHTML;
    btn.classList.add('loading');
    btn.innerHTML = `<span class="spinner"></span>${text ? ` ${escapeHtml(text)}` : ''}`;
  } else {
    btn.classList.remove('loading');
    if (btn.dataset.label) btn.innerHTML = btn.dataset.label;
    icons(btn);
  }
}

/* ------------------------------------------------------------------ */
/*  Theme                                                              */
/* ------------------------------------------------------------------ */
export function applyTheme(theme) {
  const t = theme === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem('ayaka-theme', t); } catch { /* ignore */ }
}
(function bootTheme() {
  let t = 'dark';
  try { t = localStorage.getItem('ayaka-theme') || 'dark'; } catch { /* ignore */ }
  document.documentElement.dataset.theme = t;
})();

/* ------------------------------------------------------------------ */
/*  Bi-directional scroll animations                                   */
/* ------------------------------------------------------------------ */
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let lastY = window.scrollY;
let scrollDir = 'down';
window.addEventListener('scroll', () => { const y = window.scrollY; scrollDir = y > lastY ? 'down' : 'up'; lastY = y; }, { passive: true });

let revealObserver = null;
export function initReveal(root = document) {
  const els = root.querySelectorAll('.reveal, .reveal-scale, [data-counter]');
  if (reducedMotion() || !('IntersectionObserver' in window)) {
    els.forEach((el) => { el.classList.add('in'); if (el.dataset.counter !== undefined) setCounter(el, el.dataset.counter, false); });
    return;
  }
  if (!revealObserver) {
    revealObserver = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const el = entry.target;
        if (entry.isIntersecting) {
          // entering while scrolling up -> animate from above, else from below
          el.classList.toggle('from-up', scrollDir === 'up');
          requestAnimationFrame(() => el.classList.add('in'));
          if (el.dataset.counter !== undefined && el.dataset.counter !== '') setCounter(el, el.dataset.counter, true);
        } else {
          // leaving the viewport resets the element so it animates again next time (both directions)
          el.classList.remove('in');
          el.classList.toggle('from-up', entry.boundingClientRect.top < 0);
        }
      }
    }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });
  }
  els.forEach((el) => revealObserver.observe(el));
}

function setCounter(el, target, animate) {
  const end = Number(target);
  if (!Number.isFinite(end)) { el.textContent = target; return; }
  const suffix = el.dataset.suffix || '';
  if (!animate || reducedMotion()) { el.textContent = fmtNum(end) + suffix; return; }
  const dur = 1100; const start = performance.now();
  cancelAnimationFrame(el._raf);
  const step = (now) => {
    const p = Math.min(1, (now - start) / dur);
    const eased = 1 - Math.pow(1 - p, 3);
    el.textContent = fmtNum(Math.round(end * eased)) + suffix;
    if (p < 1) el._raf = requestAnimationFrame(step);
  };
  el._raf = requestAnimationFrame(step);
}
export function counter(el, value, animate = true) { el.dataset.counter = value; setCounter(el, value, animate); }

/* ------------------------------------------------------------------ */
/*  Public navbar                                                      */
/* ------------------------------------------------------------------ */
export function initNav() {
  const nav = document.querySelector('.nav');
  if (!nav) return;
  const onScroll = () => nav.classList.toggle('scrolled', window.scrollY > 8);
  onScroll();
  window.addEventListener('scroll', onScroll, { passive: true });
  const toggle = nav.querySelector('.nav-toggle');
  const menu = nav.querySelector('.mobile-menu');
  toggle?.addEventListener('click', () => {
    menu.classList.toggle('open');
    toggle.setAttribute('aria-expanded', menu.classList.contains('open'));
  });
  menu?.querySelectorAll('a').forEach((a) => a.addEventListener('click', () => menu.classList.remove('open')));
  // swap Login/Get Started for Dashboard when a valid session exists (verified server-side)
  api('/api/auth/me').then((r) => {
    if (!r.ok) return;
    nav.querySelectorAll('[data-auth="guest"]').forEach((el) => el.classList.add('hidden'));
    nav.querySelectorAll('[data-auth="user"]').forEach((el) => el.classList.remove('hidden'));
  });
}

/* ------------------------------------------------------------------ */
/*  Landing page                                                       */
/* ------------------------------------------------------------------ */
async function initHome() {
  const meta = await getMeta();
  document.querySelectorAll('[data-base-url]').forEach((el) => { el.textContent = meta.base_url; });

  // Terminal animation (typing a real request shape against this deployment)
  const term = document.getElementById('terminal-code');
  if (term) {
    const cmd = `$ curl -s "${meta.api_base}/youtube/info?url=https://youtu.be/dQw4w9WgXcQ" \\\n    -H "Authorization: Bearer $AYAKA_KEY"\n\n`;
    const out = `{\n  "success": true,\n  "service": "AYAKA API",\n  "data": {\n    "platform": "youtube",\n    "video_id": "dQw4w9WgXcQ",\n    "title": "Rick Astley - Never Gonna Give You Up",\n    "author_name": "Rick Astley"\n  },\n  "meta": { "request_id": "req_…", "response_time": 212 }\n}`;
    const typeLoop = async () => {
      if (reducedMotion()) { term.innerHTML = escapeHtml(cmd) + highlightJson(out); return; }
      for (;;) {
        term.textContent = '';
        for (let i = 0; i <= cmd.length; i += 2) { term.innerHTML = `${escapeHtml(cmd.slice(0, i))}<span class="caret"></span>`; await new Promise((r) => setTimeout(r, 22)); }
        await new Promise((r) => setTimeout(r, 450));
        const lines = out.split('\n');
        for (let i = 1; i <= lines.length; i += 1) { term.innerHTML = escapeHtml(cmd) + highlightJson(lines.slice(0, i).join('\n')) + '<span class="caret"></span>'; await new Promise((r) => setTimeout(r, 70)); }
        await new Promise((r) => setTimeout(r, 4200));
      }
    };
    typeLoop();
  }

  // Real statistics from the database (or an honest "unavailable" state)
  const statsWrap = document.getElementById('live-stats');
  if (statsWrap) {
    const r = await api('/api/stats');
    const note = document.getElementById('stats-note');
    if (r.ok) {
      const s = r.data.data;
      const map = { total_endpoints: s.total_endpoints, active_endpoints: s.active_endpoints, total_users: s.total_users, total_api_requests: s.total_api_requests };
      statsWrap.querySelectorAll('[data-stat]').forEach((el) => { el.classList.remove('skeleton'); el.dataset.counter = map[el.dataset.stat] ?? 0; el.textContent = '0'; });
      initReveal(statsWrap);
      if (note) note.textContent = `Live values from the AYAKA API database · updated ${fmtDate(new Date())}`;
      const mini = document.querySelectorAll('[data-mini]');
      mini.forEach((el) => { el.textContent = fmtNum(map[el.dataset.mini]); });
    } else {
      statsWrap.querySelectorAll('[data-stat]').forEach((el) => { el.classList.remove('skeleton'); el.textContent = '—'; });
      if (note) note.textContent = 'Statistics are unavailable right now — the database could not be reached.';
    }
  }

  // Endpoint categories (status computed server-side from real provider config)
  const catWrap = document.getElementById('category-grid');
  if (catWrap) {
    const r = await api('/api/endpoints');
    if (!r.ok) { catWrap.innerHTML = `<div class="empty">${escapeHtml(errMsg(r))}</div>`; return; }
    const { categories } = r.data.data;
    catWrap.innerHTML = categories.map((c, i) => `
      <a class="card hover cat-card reveal" style="--d:${(i % 4) * 60}ms" href="/endpoints.html?category=${c.id}">
        <div class="cat-top"><div class="icon-box">${icon(c.icon)}</div>
          <span class="badge ${c.active ? 'badge-ok' : ''}"><span class="dot"></span>${c.active}/${c.total} active</span></div>
        <h3>${escapeHtml(c.label)}</h3><p>${escapeHtml(c.description)}</p>
      </a>`).join('');
    icons(catWrap);
    initReveal(catWrap);
    const epCount = document.querySelector('[data-endpoint-count]');
    if (epCount) epCount.textContent = r.data.data.total;
  }
}

/* ------------------------------------------------------------------ */
/*  Boot                                                               */
/* ------------------------------------------------------------------ */
document.addEventListener('DOMContentLoaded', () => {
  icons();
  initNav();
  initReveal();
  document.querySelectorAll('[data-year]').forEach((el) => { el.textContent = new Date().getFullYear(); });
  if (document.body.dataset.page === 'home') initHome();
});
