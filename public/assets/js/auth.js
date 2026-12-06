// AYAKA API — authentication pages (login, register, forgot & reset password).
import { api, errMsg, toast, setLoading, escapeHtml, icons, icon } from './app.js?v=20261207c';

const page = document.body.dataset.page;
const $ = (s) => document.querySelector(s);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function formError(form, msg) {
  const el = form.querySelector('[data-form-error]');
  if (el) el.textContent = msg || '';
}
function markInvalid(input, invalid) { input?.classList.toggle('invalid', invalid); }

function bindPasswordUi() {
  document.querySelectorAll('[data-pw-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const input = document.getElementById(btn.dataset.pwToggle);
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.innerHTML = `<i data-lucide="${show ? 'eye-off' : 'eye'}"></i>`;
      btn.setAttribute('aria-label', show ? 'Sembunyikan password' : 'Tampilkan password');
      icons(btn);
    });
  });
  const meter = document.querySelector('[data-strength]');
  const pw = document.getElementById('password');
  if (meter && pw) {
    pw.addEventListener('input', () => {
      const v = pw.value; let score = 0;
      if (v.length >= 8) score++; if (v.length >= 12) score++; if (/[a-z]/.test(v) && /[A-Z]/.test(v)) score++;
      if (/\d/.test(v)) score++; if (/[^A-Za-z0-9]/.test(v)) score++;
      meter.style.width = `${(score / 5) * 100}%`;
    });
  }
}

function validPassword(v) { return v.length >= 8 && v.length <= 128 && /[a-zA-Z]/.test(v) && /\d/.test(v); }

async function redirectIfLoggedIn() {
  const r = await api('/api/auth/me');
  if (r.ok) location.replace(safeNext());
}

function safeNext() {
  const n = new URLSearchParams(location.search).get('next');
  return n && n.startsWith('/') && !n.startsWith('//') ? n : '/dashboard.html';
}

const OAUTH_ERRORS = {
  GITHUB_NOT_CONFIGURED: 'Login GitHub belum dikonfigurasi di server ini.',
  GITHUB_STATE_INVALID: 'Sesi login GitHub kedaluwarsa atau tidak valid. Silakan coba lagi.',
  GITHUB_ACCESS_DENIED: 'Otorisasi GitHub dibatalkan.',
  GITHUB_EMAIL_EXISTS: 'Akun dengan email GitHub Anda sudah ada. Masuk dengan password Anda, lalu hubungkan GitHub di Pengaturan.',
  GITHUB_EMAIL_REQUIRED: 'Akun GitHub Anda tidak memiliki alamat email yang terverifikasi.',
  GITHUB_IN_USE: 'Akun GitHub ini sudah terhubung ke akun AYAKA lain.',
  GITHUB_UNAVAILABLE: 'GitHub tidak dapat dihubungi. Silakan coba lagi.',
  MAINTENANCE_MODE: 'AYAKA API sedang dalam pemeliharaan. Saat ini hanya administrator yang dapat masuk.'
};

// Public auth providers (GitHub, Cloudflare Turnstile, maintenance), fetched once per page.
let providersPromise = null;
function getProviders() {
  if (!providersPromise) providersPromise = api('/api/auth/providers');
  return providersPromise;
}

/* ------------------------------------------------------------------ */
/*  Cloudflare Turnstile (bot protection)                              */
/* ------------------------------------------------------------------ */
const captcha = { enabled: false, siteKey: null, action: null, widgetId: null, token: '', el: null, failed: false };
let turnstileScript = null;
function loadTurnstileScript() {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (!turnstileScript) {
    turnstileScript = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      s.async = true; s.defer = true;
      s.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error('Turnstile unavailable')));
      s.onerror = () => reject(new Error('Turnstile script blocked'));
      document.head.appendChild(s);
    });
  }
  return turnstileScript;
}
function renderTurnstile() {
  if (!window.turnstile || !captcha.el) return;
  if (captcha.widgetId !== null) { try { window.turnstile.remove(captcha.widgetId); } catch { /* already gone */ } }
  captcha.token = '';
  captcha.widgetId = window.turnstile.render(captcha.el, {
    sitekey: captcha.siteKey,
    action: captcha.action,
    theme: document.documentElement.dataset.theme === 'light' ? 'light' : 'dark',
    language: 'id',
    size: 'flexible',
    callback: (t) => { captcha.token = t; captcha.el.classList.remove('invalid'); },
    'expired-callback': () => { captcha.token = ''; },
    'error-callback': () => { captcha.token = ''; return false; }
  });
}
async function initTurnstile(action) {
  captcha.el = $('[data-turnstile]');
  if (!captcha.el) return;
  const r = await getProviders();
  const t = r.ok ? r.data.data.turnstile : null;
  if (!t?.enabled || !t.site_key) return; // not configured on the server → no widget, server does not require it
  captcha.enabled = true; captcha.siteKey = t.site_key; captcha.action = action;
  captcha.el.classList.remove('hidden');
  try {
    await loadTurnstileScript();
    renderTurnstile();
    window.addEventListener('ayaka:theme', renderTurnstile);
  } catch {
    captcha.failed = true;
    captcha.el.innerHTML = '<p class="input-error" style="margin:0">Verifikasi keamanan gagal dimuat. Nonaktifkan pemblokir konten untuk situs ini lalu muat ulang halaman.</p>';
  }
}
// Returns the token to send, or null (and shows an error) if the visitor still has to solve it.
function captchaToken(form) {
  if (!captcha.enabled) return undefined;
  if (captcha.failed || !captcha.token) {
    captcha.el?.classList.add('invalid');
    formError(form, captcha.failed ? 'Verifikasi keamanan gagal dimuat. Muat ulang halaman lalu coba lagi.' : 'Silakan selesaikan verifikasi keamanan.');
    return null;
  }
  return captcha.token;
}
// Tokens are single-use: always get a fresh one after a submit attempt.
function resetCaptcha() {
  if (!captcha.enabled || !window.turnstile || captcha.widgetId === null) return;
  captcha.token = '';
  try { window.turnstile.reset(captcha.widgetId); } catch { renderTurnstile(); }
}

// GitHub button state + errors returned by the OAuth callback (?error=CODE).
async function initGithub() {
  const btn = $('[data-github-btn]');
  const form = document.getElementById('login-form');
  if (form && new URLSearchParams(location.search).get('admin') === '1') {
    const note = document.createElement('div');
    note.className = 'notice';
    note.style.marginBottom = '14px';
    note.innerHTML = `${icon('shield-check')} <span>Masuk dengan <b>username dan password administrator</b> untuk membuka Panel Admin.</span>`;
    form.prepend(note);
    icons(note);
    form.querySelector('input')?.focus();
  }
  const code = new URLSearchParams(location.search).get('error');
  const box = $('[data-oauth-error]');
  if (code && box) { box.textContent = OAUTH_ERRORS[code] || 'Login GitHub tidak dapat diselesaikan. Silakan coba lagi.'; box.classList.remove('hidden'); }
  if (!btn) return;
  const next = new URLSearchParams(location.search).get('next');
  if (next) btn.href = `/api/auth/github?next=${encodeURIComponent(safeNext())}`;
  const r = await getProviders();
  if (r.ok && !r.data.data.github.configured) {
    btn.classList.add('disabled'); btn.setAttribute('aria-disabled', 'true');
    btn.addEventListener('click', (e) => { e.preventDefault(); toast(OAUTH_ERRORS.GITHUB_NOT_CONFIGURED, 'error'); });
    $('[data-github-hint]')?.classList.remove('hidden');
  }
  if (r.ok && r.data.data.maintenance.enabled) {
    const m = document.createElement('div');
    m.className = 'notice'; m.style.marginBottom = '14px';
    m.textContent = `Mode pemeliharaan: ${r.data.data.maintenance.message}`;
    btn.parentElement.insertBefore(m, btn);
  }
}

function initLogin() {
  redirectIfLoggedIn();
  const form = $('#login-form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const login = form.login.value.trim(); const password = form.password.value;
    markInvalid(form.login, !login); markInvalid(form.password, !password);
    if (!login || !password) return formError(form, 'Masukkan email atau username dan password Anda.');
    if (login.includes('@') && !EMAIL_RE.test(login)) { markInvalid(form.login, true); return formError(form, 'Alamat email tersebut sepertinya tidak valid.'); }
    const turnstile_token = captchaToken(form);
    if (turnstile_token === null) return;
    formError(form, '');
    const btn = form.querySelector('[type=submit]');
    setLoading(btn, true, 'Sedang masuk…');
    const r = await api('/api/auth/login', { method: 'POST', body: { login, password, turnstile_token } });
    setLoading(btn, false);
    if (!r.ok) resetCaptcha();
    if (!r.ok) { formError(form, errMsg(r)); toast(errMsg(r), 'error'); return; }
    toast(`Selamat datang kembali, ${r.data.data.user.name}`);
    location.replace(safeNext());
  });
}

function initRegister() {
  redirectIfLoggedIn();
  const form = $('#register-form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = form.name.value.trim(); const email = form.email.value.trim();
    const username = form.username.value.trim();
    const password = form.password.value; const confirm = form.confirm.value;
    const errors = [];
    const badUser = username && !/^[A-Za-z0-9][A-Za-z0-9 _.-]{1,38}[A-Za-z0-9]$/.test(username);
    markInvalid(form.username, badUser); if (badUser) errors.push('Username harus 3-40 karakter berupa huruf, angka, spasi, "_", "." atau "-".');
    markInvalid(form.name, name.length < 2); if (name.length < 2) errors.push('Nama minimal 2 karakter.');
    markInvalid(form.email, !EMAIL_RE.test(email)); if (!EMAIL_RE.test(email)) errors.push('Masukkan alamat email yang valid.');
    markInvalid(form.password, !validPassword(password)); if (!validPassword(password)) errors.push('Password minimal 8 karakter dan berisi huruf serta angka.');
    markInvalid(form.confirm, password !== confirm); if (password !== confirm) errors.push('Konfirmasi password tidak cocok.');
    if (errors.length) return formError(form, errors[0]);
    const turnstile_token = captchaToken(form);
    if (turnstile_token === null) return;
    formError(form, '');
    const btn = form.querySelector('[type=submit]');
    setLoading(btn, true, 'Membuat akun…');
    const r = await api('/api/auth/register', { method: 'POST', body: { name, email, password, username: username || undefined, turnstile_token } });
    setLoading(btn, false);
    if (!r.ok) resetCaptcha();
    if (!r.ok) { formError(form, errMsg(r)); toast(errMsg(r), 'error'); return; }
    toast('Akun berhasil dibuat');
    location.replace('/dashboard.html#api-keys');
  });
}

function initForgot() {
  const form = $('#forgot-form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = form.email.value.trim();
    markInvalid(form.email, !EMAIL_RE.test(email));
    if (!EMAIL_RE.test(email)) return formError(form, 'Masukkan alamat email yang valid.');
    const turnstile_token = captchaToken(form);
    if (turnstile_token === null) return;
    formError(form, '');
    const btn = form.querySelector('[type=submit]');
    setLoading(btn, true, 'Mengirim…');
    const r = await api('/api/auth/forgot-password', { method: 'POST', body: { email, turnstile_token } });
    setLoading(btn, false);
    resetCaptcha();
    if (!r.ok) { formError(form, errMsg(r)); toast(errMsg(r), 'error'); return; }
    const out = $('#forgot-result');
    out.classList.remove('hidden');
    const d = r.data.data;
    out.innerHTML = `<div class="notice">${escapeHtml(d.message)}${d.dev_reset_url ? `<br><br><b>Mode development:</b> SMTP belum dikonfigurasi, jadi link ditampilkan di sini.<br><a class="mono" style="word-break:break-all;color:var(--text)" href="${escapeHtml(d.dev_reset_url)}">${escapeHtml(d.dev_reset_url)}</a>` : ''}</div>`;
    toast('Permintaan diterima');
  });
}

function initReset() {
  const token = new URLSearchParams(location.search).get('token');
  const form = $('#reset-form');
  if (!token) { formError(form, 'Link reset ini tidak memiliki token. Silakan minta link baru.'); form.querySelector('[type=submit]').disabled = true; }
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const password = form.password.value; const confirm = form.confirm.value;
    if (!validPassword(password)) { markInvalid(form.password, true); return formError(form, 'Password minimal 8 karakter dan berisi huruf serta angka.'); }
    if (password !== confirm) { markInvalid(form.confirm, true); return formError(form, 'Konfirmasi password tidak cocok.'); }
    formError(form, '');
    const btn = form.querySelector('[type=submit]');
    setLoading(btn, true, 'Memperbarui…');
    const r = await api('/api/auth/reset-password', { method: 'POST', body: { token, password } });
    setLoading(btn, false);
    if (!r.ok) { formError(form, errMsg(r)); toast(errMsg(r), 'error'); return; }
    toast('Password diperbarui — silakan masuk');
    setTimeout(() => location.replace('/login.html'), 900);
  });
}

document.addEventListener('DOMContentLoaded', () => {
  bindPasswordUi();
  if (page === 'login' || page === 'register') initGithub();
  const CAPTCHA_ACTIONS = { login: 'login', register: 'register', forgot: 'forgot_password' };
  if (CAPTCHA_ACTIONS[page]) initTurnstile(CAPTCHA_ACTIONS[page]);
  ({ login: initLogin, register: initRegister, forgot: initForgot, reset: initReset })[page]?.();
});
