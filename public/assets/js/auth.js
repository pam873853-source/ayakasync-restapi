// AYAKA API — authentication pages (login, register, forgot & reset password).
import { api, errMsg, toast, setLoading, escapeHtml, icons } from './app.js';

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
      btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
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
  GITHUB_NOT_CONFIGURED: 'GitHub login is not configured on this server yet.',
  GITHUB_STATE_INVALID: 'The GitHub login session expired or was invalid. Please try again.',
  GITHUB_ACCESS_DENIED: 'GitHub authorization was cancelled.',
  GITHUB_EMAIL_EXISTS: 'An account with your GitHub email already exists. Log in with your password, then connect GitHub in Settings.',
  GITHUB_EMAIL_REQUIRED: 'Your GitHub account has no verified email address.',
  GITHUB_IN_USE: 'This GitHub account is already connected to another AYAKA account.',
  GITHUB_UNAVAILABLE: 'GitHub could not be reached. Please try again.',
  MAINTENANCE_MODE: 'AYAKA API is under maintenance. Only administrators can log in right now.'
};

// GitHub button state + errors returned by the OAuth callback (?error=CODE).
async function initGithub() {
  const btn = $('[data-github-btn]');
  const code = new URLSearchParams(location.search).get('error');
  const box = $('[data-oauth-error]');
  if (code && box) { box.textContent = OAUTH_ERRORS[code] || 'GitHub sign-in could not be completed. Please try again.'; box.classList.remove('hidden'); }
  if (!btn) return;
  const next = new URLSearchParams(location.search).get('next');
  if (next) btn.href = `/api/auth/github?next=${encodeURIComponent(safeNext())}`;
  const r = await api('/api/auth/providers');
  if (r.ok && !r.data.data.github.configured) {
    btn.classList.add('disabled'); btn.setAttribute('aria-disabled', 'true');
    btn.addEventListener('click', (e) => { e.preventDefault(); toast(OAUTH_ERRORS.GITHUB_NOT_CONFIGURED, 'error'); });
    $('[data-github-hint]')?.classList.remove('hidden');
  }
  if (r.ok && r.data.data.maintenance.enabled) {
    const m = document.createElement('div');
    m.className = 'notice'; m.style.marginBottom = '14px';
    m.textContent = `Maintenance mode: ${r.data.data.maintenance.message}`;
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
    if (!login || !password) return formError(form, 'Please enter your email or username and your password.');
    if (login.includes('@') && !EMAIL_RE.test(login)) { markInvalid(form.login, true); return formError(form, 'That email address does not look valid.'); }
    formError(form, '');
    const btn = form.querySelector('[type=submit]');
    setLoading(btn, true, 'Logging in…');
    const r = await api('/api/auth/login', { method: 'POST', body: { login, password } });
    setLoading(btn, false);
    if (!r.ok) { formError(form, errMsg(r)); toast(errMsg(r), 'error'); return; }
    toast(`Welcome back, ${r.data.data.user.name}`);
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
    markInvalid(form.username, badUser); if (badUser) errors.push('Username must be 3-40 letters, numbers, spaces, "_", "." or "-".');
    markInvalid(form.name, name.length < 2); if (name.length < 2) errors.push('Name must be at least 2 characters.');
    markInvalid(form.email, !EMAIL_RE.test(email)); if (!EMAIL_RE.test(email)) errors.push('Enter a valid email address.');
    markInvalid(form.password, !validPassword(password)); if (!validPassword(password)) errors.push('Password needs 8+ characters with letters and numbers.');
    markInvalid(form.confirm, password !== confirm); if (password !== confirm) errors.push('Passwords do not match.');
    if (errors.length) return formError(form, errors[0]);
    formError(form, '');
    const btn = form.querySelector('[type=submit]');
    setLoading(btn, true, 'Creating account…');
    const r = await api('/api/auth/register', { method: 'POST', body: { name, email, password, username: username || undefined } });
    setLoading(btn, false);
    if (!r.ok) { formError(form, errMsg(r)); toast(errMsg(r), 'error'); return; }
    toast('Account created');
    location.replace('/dashboard.html#api-keys');
  });
}

function initForgot() {
  const form = $('#forgot-form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = form.email.value.trim();
    markInvalid(form.email, !EMAIL_RE.test(email));
    if (!EMAIL_RE.test(email)) return formError(form, 'Enter a valid email address.');
    formError(form, '');
    const btn = form.querySelector('[type=submit]');
    setLoading(btn, true, 'Sending…');
    const r = await api('/api/auth/forgot-password', { method: 'POST', body: { email } });
    setLoading(btn, false);
    if (!r.ok) { formError(form, errMsg(r)); toast(errMsg(r), 'error'); return; }
    const out = $('#forgot-result');
    out.classList.remove('hidden');
    const d = r.data.data;
    out.innerHTML = `<div class="notice">${escapeHtml(d.message)}${d.dev_reset_url ? `<br><br><b>Development mode:</b> SMTP is not configured, so the link is shown here.<br><a class="mono" style="word-break:break-all;color:var(--text)" href="${escapeHtml(d.dev_reset_url)}">${escapeHtml(d.dev_reset_url)}</a>` : ''}</div>`;
    toast('Request received');
  });
}

function initReset() {
  const token = new URLSearchParams(location.search).get('token');
  const form = $('#reset-form');
  if (!token) { formError(form, 'This reset link is missing its token. Request a new one.'); form.querySelector('[type=submit]').disabled = true; }
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const password = form.password.value; const confirm = form.confirm.value;
    if (!validPassword(password)) { markInvalid(form.password, true); return formError(form, 'Password needs 8+ characters with letters and numbers.'); }
    if (password !== confirm) { markInvalid(form.confirm, true); return formError(form, 'Passwords do not match.'); }
    formError(form, '');
    const btn = form.querySelector('[type=submit]');
    setLoading(btn, true, 'Updating…');
    const r = await api('/api/auth/reset-password', { method: 'POST', body: { token, password } });
    setLoading(btn, false);
    if (!r.ok) { formError(form, errMsg(r)); toast(errMsg(r), 'error'); return; }
    toast('Password updated — please log in');
    setTimeout(() => location.replace('/login.html'), 900);
  });
}

document.addEventListener('DOMContentLoaded', () => {
  bindPasswordUi();
  if (page === 'login' || page === 'register') initGithub();
  ({ login: initLogin, register: initRegister, forgot: initForgot, reset: initReset })[page]?.();
});
