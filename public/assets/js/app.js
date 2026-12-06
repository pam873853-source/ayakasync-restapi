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
    return { ok: false, status: 0, time: Math.round(performance.now() - started), data: { success: false, error: { code: 'NETWORK_ERROR', message: 'Kesalahan jaringan — server tidak dapat dihubungi' } } };
  }
  let data = null;
  const text = await res.text();
  try { data = text ? JSON.parse(text) : null; } catch { data = { success: false, error: { code: 'INVALID_RESPONSE', message: text.slice(0, 200) } }; }
  return { ok: res.ok, status: res.status, time: Math.round(performance.now() - started), data, headers: res.headers };
}

export const errMsg = (r) => r?.data?.error?.message || `Request gagal (HTTP ${r?.status ?? '?'})`;

let metaPromise = null;
export function getMeta() {
  if (!metaPromise) metaPromise = api('/api/v1/meta').then((r) => (r.ok ? r.data.data : { base_url: location.origin, api_base: `${location.origin}/api/v1` }));
  return metaPromise;
}

/* ------------------------------------------------------------------ */
/*  Formatting                                                         */
/* ------------------------------------------------------------------ */
export const escapeHtml = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const fmtNum = (n) => (n === null || n === undefined || Number.isNaN(Number(n)) ? '—' : new Intl.NumberFormat('id-ID').format(Number(n)));
export function fmtDate(v, opts = {}) {
  if (!v) return '—';
  const tz = window.AYAKA_TZ || undefined;
  try { return new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: tz, ...opts }).format(new Date(v)); } catch { return new Date(v).toLocaleString(); }
}
export function timeAgo(v) {
  if (!v) return 'belum pernah';
  const s = Math.round((Date.now() - new Date(v).getTime()) / 1000);
  if (s < 5) return 'baru saja';
  if (s < 60) return `${s} dtk lalu`;
  if (s < 3600) return `${Math.floor(s / 60)} mnt lalu`;
  if (s < 86400) return `${Math.floor(s / 3600)} jam lalu`;
  return `${Math.floor(s / 86400)} hari lalu`;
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

export function confirmModal({ title, message, confirmText = 'Konfirmasi', danger = false, requireText = null }) {
  return new Promise((resolve) => {
    const m = openModal(`
      <h3>${escapeHtml(title)}</h3>
      <p class="muted">${escapeHtml(message)}</p>
      ${requireText ? `<div class="field" style="margin-top:16px"><label>Ketik <b>${escapeHtml(requireText)}</b> untuk konfirmasi</label><input class="input" data-confirm-input autocomplete="off"></div>` : ''}
      <div class="modal-actions">
        <button class="btn" data-cancel>Batal</button>
        <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-ok ${requireText ? 'disabled' : ''}>${escapeHtml(confirmText)}</button>
      </div>`, { onClose: (r) => resolve(Boolean(r)) });
    const ok = m.el.querySelector('[data-ok]');
    m.el.querySelector('[data-cancel]').onclick = () => m.close(false);
    ok.onclick = () => m.close(true);
    const inp = m.el.querySelector('[data-confirm-input]');
    if (inp) inp.oninput = () => { ok.disabled = inp.value.trim() !== requireText; };
  });
}

export async function copyText(text, label = 'Disalin ke clipboard') {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch { toast('Gagal menyalin — silakan salin manual', 'error'); ta.remove(); return false; }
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
// Three modes: "system" follows the OS (prefers-color-scheme), "dark" and "light" are fixed.
export const THEME_PREFS = ['system', 'dark', 'light'];
const THEME_LABELS = { system: 'Sistem', dark: 'Gelap', light: 'Terang' };
const THEME_ICONS = { system: 'monitor', dark: 'moon', light: 'sun' };
const lightQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;

export function themePref() {
  let p = document.documentElement.dataset.themePref;
  if (!THEME_PREFS.includes(p)) { try { p = localStorage.getItem('ayaka-theme'); } catch { /* ignore */ } }
  return THEME_PREFS.includes(p) ? p : 'dark';
}
export function resolveTheme(pref) {
  if (pref === 'system') return lightQuery?.matches ? 'light' : 'dark';
  return pref === 'light' ? 'light' : 'dark';
}
export function applyTheme(pref) {
  const p = THEME_PREFS.includes(pref) ? pref : 'dark';
  const root = document.documentElement;
  const before = root.dataset.theme;
  const t = resolveTheme(p);
  root.dataset.theme = t;
  root.dataset.themePref = p;
  root.style.colorScheme = t;
  try { localStorage.setItem('ayaka-theme', p); } catch { /* ignore */ }
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'light' ? '#ffffff' : '#080808');
  syncThemeSwitchers();
  if (before !== t) window.dispatchEvent(new CustomEvent('ayaka:theme', { detail: { theme: t, pref: p } }));
}
// OS theme changed while in "system" mode → follow it live.
lightQuery?.addEventListener?.('change', () => { if (themePref() === 'system') applyTheme('system'); });

export function themeSwitcherHtml(extraClass = '') {
  return `<div class="theme-switch ${extraClass}" role="radiogroup" aria-label="Tema" data-theme-switcher>
    <span class="theme-thumb" aria-hidden="true"></span>
    ${THEME_PREFS.map((p) => `<button type="button" role="radio" data-theme-set="${p}" aria-label="Tema ${THEME_LABELS[p]}" title="${THEME_LABELS[p]}"><i data-lucide="${THEME_ICONS[p]}"></i></button>`).join('')}
  </div>`;
}
export function syncThemeSwitchers() {
  const p = themePref();
  document.querySelectorAll('[data-theme-switcher]').forEach((sw) => {
    sw.dataset.active = p;
    sw.querySelectorAll('[data-theme-set]').forEach((b) => {
      const on = b.dataset.themeSet === p;
      b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1;
    });
  });
  document.querySelectorAll('select[data-theme-select]').forEach((sel) => { sel.value = p; });
}
function mountThemeSwitchers() {
  document.querySelectorAll('[data-theme-switch]').forEach((el) => { if (!el.querySelector('[data-theme-switcher]')) el.innerHTML = themeSwitcherHtml(); });
  const actions = document.querySelector('.nav .nav-actions');
  if (actions && !actions.querySelector('[data-theme-switcher]')) actions.insertAdjacentHTML('afterbegin', themeSwitcherHtml('nav-theme'));
  const authWrap = document.querySelector('.auth-wrap');
  if (authWrap && !document.querySelector('.theme-float')) authWrap.insertAdjacentHTML('beforeend', `<div class="theme-float">${themeSwitcherHtml()}</div>`);
  icons(document.body);
  syncThemeSwitchers();
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-theme-set]');
  if (!b) return;
  const pref = b.dataset.themeSet;
  if (pref === themePref()) return;
  applyTheme(pref);
  popIcon(b);
  // Let pages persist the choice (the dashboard saves it to user_settings).
  window.dispatchEvent(new CustomEvent('ayaka:theme-pref', { detail: { pref } }));
});
document.addEventListener('keydown', (e) => {
  const b = e.target.closest?.('[data-theme-set]');
  if (!b || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
  e.preventDefault();
  const i = THEME_PREFS.indexOf(b.dataset.themeSet);
  const next = THEME_PREFS[(i + (e.key === 'ArrowRight' ? 1 : 2)) % 3];
  b.parentElement.querySelector(`[data-theme-set="${next}"]`)?.click();
  b.parentElement.querySelector(`[data-theme-set="${next}"]`)?.focus();
});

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
/*  Current user (one /api/auth/me call per page load)                 */
/* ------------------------------------------------------------------ */
let mePromise = null;
export function getMe(force = false) {
  if (!mePromise || force) mePromise = api('/api/auth/me');
  return mePromise;
}

/* ------------------------------------------------------------------ */
/*  Browser keychain: AYAKASYNC keys remembered in THIS browser only.  */
/*  The server never stores the plaintext key (only its SHA-256 hash), */
/*  so the browser is the only place a full key can be reused from.   */
/* ------------------------------------------------------------------ */
const KC_STORE = 'ayaka-keychain';
const KEY_RE = /^ac_live_[A-Za-z0-9]{32}$/;
export const isApiKey = (v) => KEY_RE.test(String(v || '').trim());
function kcRead() {
  try {
    const list = JSON.parse(localStorage.getItem(KC_STORE) || '[]');
    return Array.isArray(list) ? list.filter((e) => e && isApiKey(e.key)) : [];
  } catch { return []; }
}
function kcWrite(list) {
  try { localStorage.setItem(KC_STORE, JSON.stringify(list)); } catch { /* storage disabled */ }
  window.dispatchEvent(new CustomEvent('ayaka:keychain'));
}
export const keychain = {
  all: () => kcRead(),
  // keys belonging to this user + manually pasted keys (unknown owner)
  forUser: (userId) => kcRead().filter((e) => !userId || !e.user_id || e.user_id === userId),
  get: (id) => kcRead().find((e) => e.id === id) || null,
  save(entry) {
    const key = String(entry.key || '').trim();
    if (!isApiKey(key)) return null;
    const item = { id: entry.id || `local-${key.slice(8, 16)}`, name: String(entry.name || 'Key tempelan').slice(0, 60), key, prefix: key.slice(0, 12), user_id: entry.user_id || null, saved_at: new Date().toISOString() };
    const list = kcRead().filter((e) => e.id !== item.id && e.key !== key);
    list.unshift(item);
    kcWrite(list.slice(0, 25));
    return item;
  },
  rename(id, name) { const list = kcRead(); const e = list.find((x) => x.id === id); if (e) { e.name = name; kcWrite(list); } },
  remove(id) { kcWrite(kcRead().filter((e) => e.id !== id)); },
  // drop keys of this user that were deleted / revoked on the server
  prune(userId, usableIds) {
    const keep = new Set(usableIds);
    const list = kcRead();
    const next = list.filter((e) => e.user_id !== userId || keep.has(e.id));
    if (next.length !== list.length) kcWrite(next);
  }
};
// one-time migration from the old per-tab storage
try {
  const old = sessionStorage.getItem('ayaka-playground-key');
  if (old && isApiKey(old)) { keychain.save({ key: old, name: 'Key playground' }); sessionStorage.removeItem('ayaka-playground-key'); }
} catch { /* ignore */ }
export const maskKey = (k) => (k ? `${k.slice(0, 12)}${'•'.repeat(Math.max(0, k.length - 16))}${k.slice(-4)}` : '');

/* ------------------------------------------------------------------ */
/*  Micro-interactions: press ripple + cursor spotlight                */
/* ------------------------------------------------------------------ */
const PRESSABLE = '.side-link, .bottom-nav button, .pub-bottom-nav a, .btn, .tab, .chip, .nav-links a, .mobile-menu a, .sheet-item, .ep-item, .cat-card';
export function initMicroInteractions() {
  document.addEventListener('pointerdown', (e) => {
    const el = e.target.closest(PRESSABLE);
    if (!el || el.disabled || e.button > 0) return;
    el.classList.add('is-pressed');
    const release = () => { el.classList.remove('is-pressed'); window.removeEventListener('pointerup', release); window.removeEventListener('pointercancel', release); };
    window.addEventListener('pointerup', release); window.addEventListener('pointercancel', release);
    if (reducedMotion()) return;
    const rect = el.getBoundingClientRect();
    const size = Math.max(rect.width, rect.height) * 2.2;
    const ripple = document.createElement('span');
    ripple.className = 'ripple';
    ripple.style.cssText = `width:${size}px;height:${size}px;left:${e.clientX - rect.left - size / 2}px;top:${e.clientY - rect.top - size / 2}px`;
    if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
    el.classList.add('has-ripple');
    el.appendChild(ripple);
    ripple.addEventListener('animationend', () => ripple.remove(), { once: true });
    setTimeout(() => ripple.remove(), 900);
  }, { passive: true });
  // spotlight that follows the cursor on navigation items (fine pointers only)
  if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
    document.addEventListener('pointermove', (e) => {
      const el = e.target.closest('.side-link, .nav-links a, .btn, .card.hover');
      if (!el) return;
      const r = el.getBoundingClientRect();
      el.style.setProperty('--mx', `${e.clientX - r.left}px`);
      el.style.setProperty('--my', `${e.clientY - r.top}px`);
    }, { passive: true });
  }
}

// Moves a sliding indicator to the active item of a nav container.
export function moveIndicator(container, activeEl) {
  const ind = container?.querySelector(':scope > .nav-indicator');
  if (!ind) return;
  if (!activeEl || activeEl.offsetParent === null) { ind.style.opacity = '0'; return; }
  const c = container.getBoundingClientRect(); const a = activeEl.getBoundingClientRect();
  ind.style.opacity = '1';
  if (container.dataset.indicator === 'vertical') {
    ind.style.transform = `translateY(${a.top - c.top + container.scrollTop}px)`;
    ind.style.height = `${a.height}px`;
  } else {
    ind.style.transform = `translateX(${a.left - c.left}px)`;
    ind.style.width = `${a.width}px`;
  }
}
export function popIcon(el) {
  const i = el?.querySelector('svg, i');
  if (!i || reducedMotion()) return;
  i.classList.remove('icon-pop'); void i.getBoundingClientRect(); i.classList.add('icon-pop');
}

/* ------------------------------------------------------------------ */
/*  Public navbar + mobile bottom bar                                  */
/* ------------------------------------------------------------------ */
function publicBottomNav(loggedIn) {
  const page = document.body.dataset.page;
  if (!['home', 'endpoints', 'docs', 'documentation'].includes(page)) return;
  const items = [
    { href: '/', icon: 'house', label: 'Beranda', active: page === 'home' },
    { href: '/endpoints.html', icon: 'waypoints', label: 'Endpoint', active: page === 'endpoints' },
    { href: '/documentation.html', icon: 'book-open', label: 'Dokumen', active: page === 'docs' || page === 'documentation' },
    loggedIn
      ? { href: '/dashboard.html#statistics', icon: 'chart-pie', label: 'Statistik' }
      : { href: '/register.html', icon: 'user-plus', label: 'Daftar' },
    loggedIn
      ? { href: '/dashboard.html', icon: 'layout-dashboard', label: 'Dashboard' }
      : { href: '/login.html', icon: 'log-in', label: 'Masuk' }
  ];
  let nav = document.querySelector('.pub-bottom-nav');
  if (!nav) { nav = document.createElement('nav'); nav.className = 'pub-bottom-nav'; nav.setAttribute('aria-label', 'Navigasi seluler'); document.body.appendChild(nav); }
  nav.innerHTML = `<span class="nav-indicator" aria-hidden="true"></span>${items.map((i) => `<a href="${i.href}" class="${i.active ? 'active' : ''}" ${i.active ? 'aria-current="page"' : ''}>${icon(i.icon)}<span>${i.label}</span></a>`).join('')}`;
  icons(nav);
  document.body.classList.add('has-pub-bottom-nav');
  const place = () => moveIndicator(nav, nav.querySelector('a.active'));
  requestAnimationFrame(place);
  window.addEventListener('resize', place, { passive: true });
  nav.addEventListener('click', (e) => { const a = e.target.closest('a'); if (a) { nav.querySelectorAll('a').forEach((x) => x.classList.toggle('active', x === a)); moveIndicator(nav, a); popIcon(a); } });
}

function maintenanceBanner(m) {
  if (!m?.enabled || document.querySelector('.maint-banner')) return;
  const b = document.createElement('div');
  b.className = 'maint-banner'; b.setAttribute('role', 'status');
  b.innerHTML = `${icon('construction')}<span><b>Mode pemeliharaan</b> — ${escapeHtml(m.message || 'AYAKA API untuk sementara tidak tersedia.')}</span>`;
  document.body.prepend(b);
  icons(b);
}

export function initNav() {
  const nav = document.querySelector('.nav');
  const isPublic = Boolean(nav);
  if (nav) {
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
  }
  if (!isPublic) return;
  // swap Login/Get Started for Dashboard when a valid session exists (verified server-side)
  getMe().then((r) => {
    if (r.ok) {
      nav.querySelectorAll('[data-auth="guest"]').forEach((el) => el.classList.add('hidden'));
      nav.querySelectorAll('[data-auth="user"]').forEach((el) => el.classList.remove('hidden'));
    }
    publicBottomNav(r.ok);
  });
  getMeta().then((m) => maintenanceBanner(m.maintenance)).catch(() => {});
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
      if (note) note.textContent = `Data langsung dari database AYAKA API · diperbarui ${fmtDate(new Date())}`;
      const mini = document.querySelectorAll('[data-mini]');
      mini.forEach((el) => { el.textContent = fmtNum(map[el.dataset.mini]); });
    } else {
      statsWrap.querySelectorAll('[data-stat]').forEach((el) => { el.classList.remove('skeleton'); el.textContent = '—'; });
      if (note) note.textContent = 'Statistik tidak tersedia saat ini — database tidak dapat dihubungi.';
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
          <span class="badge ${c.active ? 'badge-ok' : ''}"><span class="dot"></span>${c.active}/${c.total} aktif</span></div>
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
  mountThemeSwitchers();
  initMicroInteractions();
  initNav();
  initReveal();
  document.querySelectorAll('[data-year]').forEach((el) => { el.textContent = new Date().getFullYear(); });
  if (document.body.dataset.page === 'home') initHome();
});

// "Kembali" on public pages: go back within the site, otherwise to the landing page.
document.addEventListener('click', (e) => {
  if (!e.target.closest('[data-pub-back]')) return;
  let sameSite = false;
  try { sameSite = !!document.referrer && new URL(document.referrer).origin === location.origin && !/\/verify/.test(document.referrer); } catch { /* ignore */ }
  if (sameSite && history.length > 1) history.back(); else location.href = '/';
});
