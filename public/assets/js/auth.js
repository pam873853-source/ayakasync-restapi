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

function initLogin() {
  redirectIfLoggedIn();
  const form = $('#login-form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = form.email.value.trim(); const password = form.password.value;
    markInvalid(form.email, !EMAIL_RE.test(email)); markInvalid(form.password, !password);
    if (!EMAIL_RE.test(email) || !password) return formError(form, 'Please enter a valid email and your password.');
    formError(form, '');
    const btn = form.querySelector('[type=submit]');
    setLoading(btn, true, 'Logging in…');
    const r = await api('/api/auth/login', { method: 'POST', body: { email, password } });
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
    const password = form.password.value; const confirm = form.confirm.value;
    const errors = [];
    markInvalid(form.name, name.length < 2); if (name.length < 2) errors.push('Name must be at least 2 characters.');
    markInvalid(form.email, !EMAIL_RE.test(email)); if (!EMAIL_RE.test(email)) errors.push('Enter a valid email address.');
    markInvalid(form.password, !validPassword(password)); if (!validPassword(password)) errors.push('Password needs 8+ characters with letters and numbers.');
    markInvalid(form.confirm, password !== confirm); if (password !== confirm) errors.push('Passwords do not match.');
    if (errors.length) return formError(form, errors[0]);
    formError(form, '');
    const btn = form.querySelector('[type=submit]');
    setLoading(btn, true, 'Creating account…');
    const r = await api('/api/auth/register', { method: 'POST', body: { name, email, password } });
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
  ({ login: initLogin, register: initRegister, forgot: initForgot, reset: initReset })[page]?.();
});
