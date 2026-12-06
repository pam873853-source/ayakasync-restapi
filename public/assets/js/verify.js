// AYAKA API — Cloudflare Turnstile human check shown before the website.
import { api, errMsg, icons } from './app.js?v=20261207b';

const $ = (s) => document.querySelector(s);
const params = new URLSearchParams(location.search);
const next = (() => {
  const n = params.get('next');
  return n && n.startsWith('/') && !n.startsWith('//') && !n.startsWith('/verify') ? n : '/';
})();

const state = { widgetId: null, siteKey: null, busy: false };

function setStatus(text, kind = '') {
  const el = $('[data-gate-status]');
  el.textContent = text;
  el.dataset.kind = kind;
}
function showRetry(show) { $('[data-gate-retry]').classList.toggle('hidden', !show); }

function loadScript() {
  if (window.turnstile) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async = true;
    s.onload = () => (window.turnstile ? resolve() : reject(new Error('turnstile')));
    s.onerror = () => reject(new Error('blocked'));
    document.head.appendChild(s);
  });
}

async function submit(token) {
  if (state.busy) return;
  state.busy = true;
  setStatus('Memeriksa hasil verifikasi…');
  const r = await api('/api/gate/verify', { method: 'POST', body: { turnstile_token: token, next } });
  state.busy = false;
  if (r.ok) {
    setStatus('Berhasil diverifikasi. Mengalihkan…', 'ok');
    document.body.classList.add('gate-passed');
    setTimeout(() => location.replace(r.data.data.next || next), 350);
    return;
  }
  setStatus(errMsg(r), 'error');
  showRetry(true);
  try { window.turnstile.reset(state.widgetId); } catch { /* widget gone */ }
}

function render() {
  const el = $('[data-turnstile]');
  if (state.widgetId !== null) { try { window.turnstile.remove(state.widgetId); } catch { /* ignore */ } }
  el.classList.remove('hidden');
  state.widgetId = window.turnstile.render(el, {
    sitekey: state.siteKey,
    action: 'gate',
    theme: document.documentElement.dataset.theme === 'light' ? 'light' : 'dark',
    language: 'id',
    size: 'flexible',
    callback: (t) => submit(t),
    'expired-callback': () => { setStatus('Verifikasi kedaluwarsa. Silakan ulangi.', 'error'); showRetry(true); },
    'error-callback': () => { setStatus('Verifikasi gagal dimuat. Periksa koneksi Anda lalu coba lagi.', 'error'); showRetry(true); return false; }
  });
  setStatus('Selesaikan verifikasi di atas untuk melanjutkan.');
}

async function boot() {
  icons();
  const st = await api('/api/gate/status');
  if (st.ok && (!st.data.data.enabled || st.data.data.verified)) { location.replace(next); return; }
  const p = await api('/api/auth/providers');
  const t = p.ok ? p.data.data.turnstile : null;
  if (!t?.enabled) { location.replace(next); return; }
  state.siteKey = t.site_key;
  try {
    await loadScript();
    render();
    window.addEventListener('ayaka:theme', () => { if (!state.busy) render(); });
  } catch {
    setStatus('Verifikasi Cloudflare diblokir oleh browser atau ekstensi (mis. ad-blocker). Nonaktifkan untuk situs ini lalu muat ulang.', 'error');
    showRetry(true);
  }
}

$('[data-gate-retry]').addEventListener('click', () => {
  showRetry(false);
  if (window.turnstile && state.siteKey) render(); else location.reload();
});

document.addEventListener('DOMContentLoaded', boot);
