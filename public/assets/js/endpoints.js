// AYAKA API — endpoint catalogue, per-endpoint playground, code generator and documentation.
import {
  api, errMsg, getMeta, getMe, escapeHtml, highlightJson, icons, icon, toast, copyText, setLoading, initReveal, fmtNum, keychain, isApiKey, maskKey
} from './app.js?v=20261207c';

/* ------------------------------------------------------------------ */
/*  Data                                                               */
/* ------------------------------------------------------------------ */
let catalogPromise = null;
export function loadCatalog(force = false) {
  if (!catalogPromise || force) {
    catalogPromise = api('/api/endpoints').then((r) => {
      if (!r.ok) { catalogPromise = null; throw new Error(errMsg(r)); }
      return r.data.data;
    });
  }
  return catalogPromise;
}

export function statusBadge(status) {
  if (status === 'active') return '<span class="badge badge-ok"><span class="dot"></span>Aktif</span>';
  if (status === 'provider_not_configured') return '<span class="badge badge-warn"><span class="dot"></span>Provider belum dikonfigurasi</span>';
  return `<span class="badge badge-err"><span class="dot"></span>${escapeHtml(status)}</span>`;
}

/* ------------------------------------------------------------------ */
/*  Code generator                                                     */
/* ------------------------------------------------------------------ */
export const LANGS = [
  { id: 'curl', label: 'cURL' },
  { id: 'javascript', label: 'JavaScript' },
  { id: 'node', label: 'Node.js' },
  { id: 'php', label: 'PHP' },
  { id: 'python', label: 'Python' }
];

const q = (s) => String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
const sq = (s) => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");

export function generateCode(lang, { baseUrl, route, method = 'GET', targetUrl, apiKey }) {
  const key = apiKey || 'API_KEY_ANDA';
  const target = targetUrl || 'VIDEO_URL';
  const endpoint = `${baseUrl}${route}`;
  const full = `${endpoint}?url=${encodeURIComponent(target)}`;
  switch (lang) {
    case 'curl':
      return `curl -X ${method} "${q(full)}" \\\n  -H "Authorization: Bearer ${q(key)}"`;
    case 'javascript':
      return `const response = await fetch(\n  "${q(full)}",\n  {\n    method: "${method}",\n    headers: {\n      Authorization: "Bearer ${q(key)}"\n    }\n  }\n);\n\nconst data = await response.json();\nconsole.log(data);`;
    case 'node':
      return `// Node.js 18+ (built-in fetch)\nconst params = new URLSearchParams({\n  url: "${q(target)}"\n});\n\nconst response = await fetch(\`${endpoint.replace(/`/g, '\\`')}?\${params}\`, {\n  method: "${method}",\n  headers: {\n    Authorization: "Bearer ${q(key)}"\n  }\n});\n\nif (!response.ok) {\n  console.error("Request failed:", response.status);\n}\n\nconst data = await response.json();\nconsole.log(data);`;
    case 'php':
      return `<?php\n\n$ch = curl_init();\n\ncurl_setopt_array($ch, [\n    CURLOPT_URL => "${q(endpoint)}?" . http_build_query(["url" => "${q(target)}"]),\n    CURLOPT_CUSTOMREQUEST => "${method}",\n    CURLOPT_RETURNTRANSFER => true,\n    CURLOPT_HTTPHEADER => [\n        "Authorization: Bearer ${q(key)}"\n    ]\n]);\n\n$response = curl_exec($ch);\ncurl_close($ch);\n\necho $response;\n\n?>`;
    case 'python':
      return `import requests\n\nurl = "${q(endpoint)}"\n\nheaders = {\n    "Authorization": "Bearer ${q(key)}"\n}\n\nparams = {\n    "url": "${q(target)}"\n}\n\nresponse = requests.${method.toLowerCase()}(url, headers=headers, params=params)\n\nprint(response.json())`;
    default: return '';
  }
}

function codeBlock(code, label) {
  return `<div class="code"><div class="code-head"><span>${escapeHtml(label)}</span>
    <button class="btn btn-sm btn-ghost" data-copy-code>${icon('copy')} Salin Kode</button></div><pre>${escapeHtml(code)}</pre></div>`;
}

/* ------------------------------------------------------------------ */
/*  Client side URL validation (server validates again)                */
/* ------------------------------------------------------------------ */
function validateClientUrl(value, allowed) {
  const v = value.trim();
  if (!v) return 'Silakan masukkan URL.';
  let u;
  try { u = new URL(v); } catch { return 'URL tidak valid. Sertakan https://'; }
  if (!['http:', 'https:'].includes(u.protocol)) return 'Hanya URL http dan https yang diizinkan.';
  if (allowed && !allowed.some((d) => u.hostname === d || u.hostname.endsWith(`.${d}`))) return `Endpoint ini hanya menerima URL dari: ${allowed.join(', ')}`;
  return null;
}

/* ------------------------------------------------------------------ */
/*  Media preview from real response data                              */
/* ------------------------------------------------------------------ */
function collectMedia(data) {
  if (!data || typeof data !== 'object') return [];
  const out = [];
  const push = (type, url, label) => { if (typeof url === 'string' && /^https:\/\//.test(url) && !out.some((m) => m.url === url)) out.push({ type, url, label }); };
  if (Array.isArray(data.media)) data.media.forEach((m) => push(m.type, m.url, m.label));
  if (Array.isArray(data.thumbnails)) data.thumbnails.filter((t) => t.available !== false).forEach((t) => push('image', t.url, t.quality));
  else if (data.thumbnails && typeof data.thumbnails === 'object') Object.entries(data.thumbnails).forEach(([k, t]) => push('image', t?.url, k));
  if (data.thumbnail_url) push('image', data.thumbnail_url, 'thumbnail');
  if (data.media_kind && data.final_url && ['image', 'video', 'audio'].includes(data.media_kind)) push(data.media_kind, data.final_url, data.filename || data.media_kind);
  return out.slice(0, 12);
}

function mediaHtml(items) {
  if (!items.length) return '';
  return `<div class="card-title" style="margin:6px 0 10px">${icon('image')} Pratinjau media</div><div class="media-grid">${items.map((m) => `
    <div class="media-tile">
      ${m.type === 'image' ? `<img src="${escapeHtml(m.url)}" alt="${escapeHtml(m.label || 'media')}" loading="lazy" referrerpolicy="no-referrer">`
      : m.type === 'audio' ? `<div style="padding:10px"><audio controls preload="none" src="${escapeHtml(m.url)}"></audio></div>`
      : `<video controls preload="none" src="${escapeHtml(m.url)}"></video>`}
      <div class="mt-body"><span class="muted">${escapeHtml(m.type)} · ${escapeHtml(m.label || '')}</span>
      <a class="btn btn-sm" href="${escapeHtml(m.url)}" target="_blank" rel="noopener noreferrer">${icon('external-link')}</a></div>
    </div>`).join('')}</div>`;
}

/* ------------------------------------------------------------------ */
/*  Playground — one independent instance per endpoint                 */
/* ------------------------------------------------------------------ */
export async function mountPlayground(container, ep, { loggedIn = false, userId = null, compact = false } = {}) {
  const meta = await getMeta();
  const uid = ep.slug;
  const state = { lang: 'curl', panel: 'response', mask: false, lastResult: null };

  container.innerHTML = `
    <div class="grid" style="gap:16px">
      <div class="card endpoint-head">
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
          <span class="badge">${escapeHtml(ep.category_label)}</span>${statusBadge(ep.status)}
          <span class="badge">${escapeHtml(ep.provider_type)}</span>
        </div>
        <h2>${escapeHtml(ep.name)}</h2>
        <p class="muted">${escapeHtml(ep.description)}</p>
        <div class="route-line"><span class="method">${ep.method}</span><span>${escapeHtml(meta.base_url)}${escapeHtml(ep.route)}?url=</span>
          <button class="btn btn-sm btn-ghost" style="margin-left:auto" data-copy-route aria-label="Salin URL endpoint">${icon('copy')}</button></div>
        ${ep.status !== 'active' ? `<div class="notice">${icon('triangle-alert')} <b>Provider belum dikonfigurasi.</b> Endpoint ini membutuhkan provider di sisi server (${escapeHtml(ep.required_env.join(', ') || 'lihat dokumentasi')}). Request akan mengembalikan <code class="inline-code">PROVIDER_NOT_CONFIGURED</code> (HTTP 503) sampai operator mengonfigurasinya — tidak pernah ada hasil palsu.</div>` : ''}
      </div>

      <form class="card" data-pg-form novalidate>
        <div class="card-header"><div class="card-title">${icon('play')} Coba Endpoint</div></div>
        <div class="field">
          <label for="pg-url-${uid}">${escapeHtml(ep.input.label)}</label>
          <input class="input" id="pg-url-${uid}" name="url" type="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="${escapeHtml(ep.input.placeholder)}">
          <span class="input-hint">Contoh: <button type="button" class="btn btn-sm btn-ghost mono" data-use-example style="height:24px;padding:0 6px">${escapeHtml(ep.input.example)}</button></span>
          <span class="input-error" data-url-error></span>
        </div>
        <div class="field">
          <label for="pg-auth-${uid}">Autentikasi</label>
          <select class="input" id="pg-auth-${uid}" data-auth-mode></select>
          <div class="input-group hidden" data-paste-row style="margin-top:8px">
            <input class="input mono" id="pg-key-${uid}" data-key-input type="password" autocomplete="off" spellcheck="false" placeholder="ac_live_…" aria-label="AYAKASYNC API key">
            <button type="button" class="btn" data-save-key title="Ingat key ini di browser ini">${icon('bookmark-plus')} Simpan</button>
          </div>
          <span class="input-hint" data-auth-hint></span>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn btn-primary" type="submit" data-submit>${icon('send')} Kirim</button>
          <button class="btn" type="button" data-reset>${icon('rotate-ccw')} Atur ulang</button>
        </div>
      </form>

      <div class="card">
        <div class="card-header" style="margin-bottom:0">
          <div class="tabs" role="tablist" style="margin:0;border:0">
            <button type="button" class="tab active" data-panel="response">Respons API</button>
            <button type="button" class="tab" data-panel="curl">cURL Otomatis</button>
            <button type="button" class="tab" data-panel="code">Contoh Kode</button>
          </div>
          <div class="result-meta" data-result-meta></div>
        </div>
        <div style="margin-top:12px" data-panel-body="response">
          <div class="empty" data-response-empty>${icon('braces')}Kirim request untuk melihat respons JSON asli dari server.</div>
          <div data-response class="hidden"></div>
        </div>
        <div class="hidden" style="margin-top:12px" data-panel-body="curl"></div>
        <div class="hidden" style="margin-top:12px" data-panel-body="code">
          <div class="tabs" data-lang-tabs>${LANGS.map((l) => `<button type="button" class="tab ${l.id === 'curl' ? 'active' : ''}" data-lang="${l.id}">${l.label}</button>`).join('')}</div>
          <div data-code></div>
        </div>
        <label class="checkbox" style="margin-top:12px;font-size:13px"><input type="checkbox" data-mask-key> Sembunyikan API key di kode otomatis (untuk tangkapan layar)</label>
      </div>
    </div>`;
  icons(container);

  const $ = (s) => container.querySelector(s);
  const urlInput = $(`#pg-url-${CSS.escape(uid)}`);
  const keyInput = $('[data-key-input]');
  const modeSel = $('[data-auth-mode]');
  const AUTH_PREF = 'ayaka-pg-auth';

  // Options: dashboard session, every key remembered in this browser, or paste a key.
  function buildAuthOptions() {
    const keys = keychain.forUser(userId);
    let pref = ''; try { pref = localStorage.getItem(AUTH_PREF) || ''; } catch { /* ignore */ }
    const opts = [];
    if (loggedIn) opts.push({ v: 'session', t: 'Sesi dashboard (tanpa key)' });
    keys.forEach((k) => opts.push({ v: `kc:${k.id}`, t: `API key · ${k.name} (${k.prefix}…)` }));
    opts.push({ v: 'paste', t: 'Tempel API key AYAKASYNC…' });
    const values = opts.map((o) => o.v);
    const current = modeSel.value && values.includes(modeSel.value) ? modeSel.value : null;
    const chosen = current || (values.includes(pref) ? pref : (keys[0] ? `kc:${keys[0].id}` : values[0]));
    modeSel.innerHTML = opts.map((o) => `<option value="${escapeHtml(o.v)}">${escapeHtml(o.t)}</option>`).join('');
    modeSel.value = chosen;
  }

  // The key that will be used for the request and shown in generated code.
  const activeKey = () => {
    const v = modeSel.value;
    if (v.startsWith('kc:')) return keychain.get(v.slice(3))?.key || '';
    if (v === 'paste') return keyInput.value.trim();
    return '';
  };

  const syncAuthUi = () => {
    const v = modeSel.value;
    $('[data-paste-row]').classList.toggle('hidden', v !== 'paste');
    const hint = $('[data-auth-hint]');
    if (v === 'session') {
      hint.textContent = keychain.forUser(userId).length
        ? 'Memakai sesi login Anda (tercatat sebagai "playground"). Pilih API key tersimpan untuk melihatnya di cURL otomatis.'
        : 'Memakai sesi login Anda (tercatat sebagai "playground"). Kode otomatis menampilkan API_KEY_ANDA — buat key di menu API Key dan key itu akan muncul di sini.';
    } else if (v === 'paste') {
      hint.textContent = 'Hanya dikirim di header Authorization, tidak pernah di URL. Klik Simpan untuk mengingatnya di browser ini.';
    } else {
      const k = keychain.get(v.slice(3));
      hint.textContent = k ? `Memakai "${k.name}" — hanya diingat di browser ini (server hanya menyimpan hash SHA-256-nya). Dikirim di header Authorization.` : '';
    }
    try { if (v !== 'paste') localStorage.setItem(AUTH_PREF, v); } catch { /* ignore */ }
  };
  modeSel.addEventListener('change', () => { syncAuthUi(); renderCode(); if (modeSel.value === 'paste') keyInput.focus(); });
  buildAuthOptions();
  syncAuthUi();
  const onKeychain = () => { if (!container.isConnected) { window.removeEventListener('ayaka:keychain', onKeychain); return; } buildAuthOptions(); syncAuthUi(); renderCode(); };
  window.addEventListener('ayaka:keychain', onKeychain);

  $('[data-save-key]').addEventListener('click', () => {
    const k = keyInput.value.trim();
    if (!isApiKey(k)) { keyInput.classList.add('invalid'); toast('Itu bukan format key AYAKASYNC (ac_live_ + 32 karakter)', 'error'); return; }
    keyInput.classList.remove('invalid');
    const saved = keychain.save({ key: k, name: 'Key tempelan' });
    keyInput.value = '';
    modeSel.value = `kc:${saved.id}`;
    buildAuthOptions(); modeSel.value = `kc:${saved.id}`; syncAuthUi(); renderCode();
    toast('API key disimpan di browser ini');
  });

  const keyForCode = () => {
    const k = activeKey();
    if (!k) return 'API_KEY_ANDA';
    return state.mask ? maskKey(k) : k;
  };

  function renderCode() {
    const opts = { baseUrl: meta.base_url, route: ep.route, method: ep.method, targetUrl: urlInput.value.trim() || ep.input.example, apiKey: keyForCode() };
    $('[data-panel-body="curl"]').innerHTML = codeBlock(generateCode('curl', opts), 'cURL');
    $('[data-code]').innerHTML = codeBlock(generateCode(state.lang, opts), LANGS.find((l) => l.id === state.lang).label);
    icons(container);
  }

  container.addEventListener('click', (e) => {
    const copyBtn = e.target.closest('[data-copy-code]');
    if (copyBtn) {
      // copy always uses the real key when present so the snippet works
      const raw = activeKey();
      const lang = copyBtn.closest('[data-panel-body="curl"]') ? 'curl' : state.lang;
      copyText(generateCode(lang, { baseUrl: meta.base_url, route: ep.route, method: ep.method, targetUrl: urlInput.value.trim() || ep.input.example, apiKey: raw || 'API_KEY_ANDA' }), 'Kode disalin');
      return;
    }
    const p = e.target.closest('[data-panel]');
    if (p) {
      state.panel = p.dataset.panel;
      container.querySelectorAll('[data-panel]').forEach((t) => t.classList.toggle('active', t === p));
      container.querySelectorAll('[data-panel-body]').forEach((b) => b.classList.toggle('hidden', b.dataset.panelBody !== state.panel));
      return;
    }
    const l = e.target.closest('[data-lang]');
    if (l) {
      state.lang = l.dataset.lang;
      container.querySelectorAll('[data-lang]').forEach((t) => t.classList.toggle('active', t === l));
      renderCode();
    }
  });
  $('[data-copy-route]').addEventListener('click', () => copyText(`${meta.base_url}${ep.route}`, 'URL endpoint disalin'));
  $('[data-use-example]').addEventListener('click', () => { urlInput.value = ep.input.example; urlInput.dispatchEvent(new Event('input')); urlInput.focus(); });
  $('[data-mask-key]').addEventListener('change', (e) => { state.mask = e.target.checked; renderCode(); });
  urlInput.addEventListener('input', () => { $('[data-url-error]').textContent = ''; urlInput.classList.remove('invalid'); renderCode(); });
  keyInput.addEventListener('input', () => { keyInput.classList.remove('invalid'); renderCode(); });

  $('[data-reset]').addEventListener('click', () => {
    urlInput.value = '';
    $('[data-url-error]').textContent = '';
    urlInput.classList.remove('invalid');
    $('[data-response]').classList.add('hidden');
    $('[data-response]').innerHTML = '';
    $('[data-response-empty]').classList.remove('hidden');
    $('[data-result-meta]').innerHTML = '';
    renderCode();
  });

  $('[data-pg-form]').addEventListener('submit', async (e) => {
    e.preventDefault();
    const value = urlInput.value.trim();
    const err = validateClientUrl(value, ep.allowed_domains);
    if (err) { $('[data-url-error]').textContent = err; urlInput.classList.add('invalid'); urlInput.focus(); return; }
    const headers = {};
    if (modeSel.value !== 'session') {
      const k = activeKey();
      if (!k) { toast('Masukkan API key AYAKASYNC atau masuk untuk memakai sesi Anda', 'error'); keyInput.focus(); return; }
      headers.Authorization = `Bearer ${k}`;
    } else headers['X-Ayaka-Playground'] = '1';

    const btn = $('[data-submit]');
    setLoading(btn, true, 'Memproses…');
    $('[data-response-empty]').classList.add('hidden');
    const box = $('[data-response]');
    box.classList.remove('hidden');
    box.innerHTML = '<div class="skeleton sk-line" style="width:40%"></div><div class="skeleton sk-line" style="width:70%"></div><div class="skeleton sk-line" style="width:55%"></div><div class="skeleton sk-block" style="margin-top:12px"></div>';
    const r = await api(`${ep.route}?url=${encodeURIComponent(value)}`, { headers });
    setLoading(btn, false);

    const serverTime = r.data?.meta?.response_time;
    $('[data-result-meta]').innerHTML = `
      <span class="badge ${r.ok ? 'badge-ok' : 'badge-err'}"><span class="dot"></span>HTTP ${r.status || 'ERR'}</span>
      <span class="badge">${icon('timer')} ${fmtNum(r.time)} ms</span>
      ${serverTime !== undefined ? `<span class="badge">server ${fmtNum(serverTime)} ms</span>` : ''}`;
    box.innerHTML = `${r.ok ? mediaHtml(collectMedia(r.data.data)) : ''}
      <div class="code" style="margin-top:${r.ok ? 14 : 0}px"><div class="code-head"><span>${r.data?.meta?.request_id ? escapeHtml(r.data.meta.request_id) : 'respons'}</span>
      <button class="btn btn-sm btn-ghost" data-copy-json>${icon('copy')} Salin JSON</button></div><pre>${highlightJson(r.data)}</pre></div>`;
    box.querySelector('[data-copy-json]').addEventListener('click', () => copyText(JSON.stringify(r.data, null, 2), 'JSON disalin'));
    icons(box);
    // switch to the response panel to show the result
    container.querySelector('[data-panel="response"]').click();
    if (r.ok) toast(`${ep.name}: berhasil`);
    else toast(`${r.data?.error?.code || 'ERROR'}: ${errMsg(r)}`, 'error', 5000);
    container.dispatchEvent(new CustomEvent('ayaka:request', { bubbles: true, detail: { ok: r.ok, status: r.status } }));
  });

  renderCode();
  if (compact) container.querySelector('.endpoint-head')?.classList.add('compact');
}

/* ------------------------------------------------------------------ */
/*  Endpoint documentation block (used on endpoint pages & docs)       */
/* ------------------------------------------------------------------ */
export function endpointDocHtml(ep, baseUrl) {
  return `
    <div class="doc-ep" id="ep-${escapeHtml(ep.slug)}">
      <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:center">
        <h3 style="margin:0">${escapeHtml(ep.name)}</h3>${statusBadge(ep.status)}
      </div>
      <p>${escapeHtml(ep.description)}</p>
      <div class="route-line"><span class="method">${ep.method}</span><span>${escapeHtml(baseUrl)}${escapeHtml(ep.route)}</span></div>
      <div style="overflow-x:auto"><table class="param-table">
        <thead><tr><th>Header / Parameter</th><th>Lokasi</th><th>Wajib</th><th>Deskripsi</th></tr></thead>
        <tbody>
          ${ep.headers.map((h) => `<tr><td><code class="inline-code">${escapeHtml(h.name)}</code></td><td>header</td><td>${h.required ? 'ya*' : 'tidak'}</td><td>${escapeHtml(h.description)}</td></tr>`).join('')}
          ${ep.parameters.map((p) => `<tr><td><code class="inline-code">${escapeHtml(p.name)}</code></td><td>${p.in}</td><td>${p.required ? 'ya' : 'tidak'}</td><td>${escapeHtml(p.description)}</td></tr>`).join('')}
        </tbody></table><p class="dim" style="font-size:12px;margin-top:6px">* Wajib salah satu: Authorization atau X-API-Key.</p></div>
      <div class="grid grid-2">
        <div><div class="kicker" style="margin-bottom:8px">Contoh request</div>${codeBlock(generateCode('curl', { baseUrl, route: ep.route, method: ep.method, targetUrl: ep.input.example }), 'cURL')}</div>
        <div><div class="kicker" style="margin-bottom:8px">Respons error</div><div class="code"><pre>${highlightJson(ep.example_error)}</pre></div></div>
      </div>
      <div><div class="kicker" style="margin-bottom:8px">Contoh respons (struktur)</div><div class="code"><pre>${highlightJson(ep.example_response)}</pre></div></div>
      <div><a class="btn btn-sm" href="/endpoints.html?slug=${encodeURIComponent(ep.slug)}">${icon('play')} Coba Endpoint</a></div>
    </div>`;
}

function bindCopyCode(root) {
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-copy-code]');
    if (b && !b.closest('[data-pg-form]') && !b.closest('[data-panel-body]')) copyText(b.closest('.code').querySelector('pre').textContent, 'Kode disalin');
  });
}

/* ------------------------------------------------------------------ */
/*  Catalogue list rendering                                           */
/* ------------------------------------------------------------------ */
/** Smoothly animate a freshly swapped panel in (respects reduced motion). */
export function swapIn(el) {
  if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  el.classList.remove('swap-in');
  void el.offsetWidth;
  el.classList.add('swap-in');
}

/** On stacked (mobile) layouts, glide the panel into view only if its top is off-screen. Never jumps to the page top. */
export function revealIfHidden(el) {
  if (!el) return;
  const r = el.getBoundingClientRect();
  const topbar = document.querySelector('.topbar, .nav')?.getBoundingClientRect().height || 64;
  if (r.top >= topbar && r.top < innerHeight * 0.6) return;
  const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
  window.scrollTo({ top: Math.max(0, scrollY + r.top - topbar - 12), behavior });
}

/**
 * Accordion on stacked (mobile/tablet) layouts: put the detail panel directly under the tapped endpoint.
 * On wide layouts the panel returns to its own column. Keeps the tapped item at the same screen position.
 */
export const STACKED_MQ = '(max-width: 1100px)';
export function placeDetail(list, detail, home, anchor) {
  if (!list || !detail || !home) return;
  const active = list.querySelector('.ep-item.active');
  // anchor = { el, top } measured at tap time, before any panel was swapped
  const before = anchor?.top;
  if (matchMedia(STACKED_MQ).matches && active) {
    if (active.nextElementSibling !== detail) active.after(detail);
    detail.classList.add('ep-inline');
  } else {
    if (detail.parentElement !== home) home.appendChild(detail);
    detail.classList.remove('ep-inline');
  }
  if (anchor?.el && before !== undefined) {
    const delta = anchor.el.getBoundingClientRect().top - before;
    if (Math.abs(delta) > 1) window.scrollBy({ top: delta, behavior: 'instant' });
  }
}

export function endpointListHtml(endpoints, activeSlug, hrefFn) {
  if (!endpoints.length) return `<div class="empty">${icon('search-x')}Tidak ada endpoint yang cocok dengan filter Anda.</div>`;
  return endpoints.map((e) => `
    <a class="ep-item ${e.slug === activeSlug ? 'active' : ''}" href="${hrefFn(e)}" data-slug="${escapeHtml(e.slug)}">
      <span class="method">${e.method}</span>
      <div class="ep-meta"><div class="ep-name">${escapeHtml(e.name)}</div><div class="ep-route">${escapeHtml(e.route)}</div></div>
      <span class="badge ${e.status === 'active' ? 'badge-ok' : 'badge-warn'}" title="${escapeHtml(e.status)}"><span class="dot"></span>${e.status === 'active' ? 'Aktif' : 'Perlu setup'}</span>
    </a>`).join('');
}

/* ------------------------------------------------------------------ */
/*  Public endpoints page                                              */
/* ------------------------------------------------------------------ */
async function initEndpointsPage() {
  const root = document.getElementById('endpoints-root');
  const params = new URLSearchParams(location.search);
  let catalog;
  try { catalog = await loadCatalog(); } catch (err) { root.innerHTML = `<div class="empty">${icon('server-crash')}${escapeHtml(err.message)}</div>`; icons(root); return; }
  const me = await getMe();
  const loggedIn = me.ok;
  const userId = me.ok ? me.data.data.user.id : null;
  const slug = params.get('slug');

  if (slug) {
    const ep = catalog.endpoints.find((e) => e.slug === slug);
    if (!ep) { root.innerHTML = `<div class="empty">${icon('search-x')}Endpoint tidak ditemukan. <a href="/endpoints.html" style="text-decoration:underline">Lihat semua endpoint</a></div>`; icons(root); return; }
    document.querySelector('[data-pub-back]')?.classList.add('hidden');
    root.innerHTML = `
      <a href="/endpoints.html?category=${ep.category}" class="btn btn-ghost btn-sm" style="margin-bottom:16px">${icon('arrow-left')} Endpoint ${escapeHtml(ep.category_label)}</a>
      <div class="pg-layout">
        <div class="ep-list" data-detail-list>${endpointListHtml(catalog.endpoints.filter((e) => e.category === ep.category), ep.slug, (e) => `/endpoints.html?slug=${e.slug}`)}</div>
        <div data-detail></div>
      </div>`;
    icons(root);
    const list = root.querySelector('[data-detail-list]');
    const detail = root.querySelector('[data-detail]');
    const home = root.querySelector('.pg-layout');
    let current = null;
    let anchor = null;
    matchMedia(STACKED_MQ).addEventListener('change', () => placeDetail(list, detail, home));
    const showDetail = async (target, animate) => {
      if (current === target.slug) return;
      current = target.slug;
      document.title = `${target.name} — AYAKA API`;
      list.querySelectorAll('.ep-item').forEach((a) => {
        const on = a.dataset.slug === target.slug;
        a.classList.toggle('active', on);
        if (on) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
      });
      detail.innerHTML = `<div class="grid ep-detail" style="gap:20px">
          ${!loggedIn ? `<div class="notice">${icon('info')} <a href="/login.html?next=${encodeURIComponent(`/endpoints.html?slug=${target.slug}`)}" style="color:var(--text);text-decoration:underline">Masuk</a> untuk memakai sesi dashboard, atau tempel API key AYAKASYNC di bawah.</div>` : ''}
          <div data-playground></div>
          <div><div class="kicker" style="margin-bottom:10px">Dokumentasi</div>${endpointDocHtml(target, catalog.base_url)}</div>
        </div>`;
      icons(detail);
      bindCopyCode(detail.querySelector('.doc-ep'));
      placeDetail(list, detail, home, anchor);
      await mountPlayground(detail.querySelector('[data-playground]'), target, { loggedIn, userId });
      if (animate) swapIn(detail);
    };
    list.addEventListener('click', (e) => {
      const a = e.target.closest('.ep-item');
      if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
      const target = catalog.endpoints.find((x) => x.slug === a.dataset.slug);
      if (!target) return;
      e.preventDefault();
      if (target.slug === current) return;
      anchor = { el: a, top: a.getBoundingClientRect().top };
      history.pushState({ slug: target.slug }, '', `/endpoints.html?slug=${target.slug}`);
      showDetail(target, true).then(() => { anchor = null; if (!detail.classList.contains('ep-inline')) revealIfHidden(detail); });
    });
    window.addEventListener('popstate', () => {
      const sl = new URLSearchParams(location.search).get('slug');
      const target = sl && catalog.endpoints.find((x) => x.slug === sl && x.category === ep.category);
      if (target) showDetail(target, true); else location.reload();
    });
    await showDetail(ep, false);
    return;
  }

  let category = params.get('category') || 'all';
  let search = '';
  root.innerHTML = `
    <div class="section-title reveal" style="margin-bottom:20px"><div><h2>Endpoint</h2><p>${catalog.total} endpoint · ${catalog.active} aktif di server ini. Status mengikuti konfigurasi provider yang sebenarnya.</p></div></div>
    <div class="toolbar" style="margin-bottom:12px"><input class="input grow" type="search" placeholder="Cari endpoint…" data-search aria-label="Cari endpoint"></div>
    <div class="cat-filter" style="margin-bottom:20px" data-cats>
      <button class="chip" data-cat="all">Semua</button>
      ${catalog.categories.map((c) => `<button class="chip" data-cat="${c.id}">${icon(c.icon)} ${escapeHtml(c.label)} <span class="dim">${c.active}/${c.total}</span></button>`).join('')}
    </div>
    <div class="ep-list" data-list></div>`;
  const render = () => {
    root.querySelectorAll('[data-cat]').forEach((b) => b.classList.toggle('active', b.dataset.cat === category));
    const s = search.toLowerCase();
    const list = catalog.endpoints.filter((e) => (category === 'all' || e.category === category) && (!s || `${e.name} ${e.route} ${e.description}`.toLowerCase().includes(s)));
    root.querySelector('[data-list]').innerHTML = endpointListHtml(list, null, (e) => `/endpoints.html?slug=${e.slug}`);
    icons(root);
  };
  root.querySelector('[data-cats]').addEventListener('click', (e) => {
    const b = e.target.closest('[data-cat]'); if (!b) return;
    category = b.dataset.cat;
    history.replaceState(null, '', category === 'all' ? '/endpoints.html' : `/endpoints.html?category=${category}`);
    render();
  });
  root.querySelector('[data-search]').addEventListener('input', (e) => { search = e.target.value; render(); });
  render();
  initReveal(root);
}

/* ------------------------------------------------------------------ */
/*  Documentation page                                                 */
/* ------------------------------------------------------------------ */
const ERROR_CODES = [
  [400, 'INVALID_URL', 'URL tidak valid, memakai skema/port yang diblokir, atau tidak sesuai format endpoint'],
  [400, 'INVALID_DOMAIN', 'Domain URL tidak didukung oleh endpoint ini'],
  [400, 'MISSING_PARAMETER', 'Parameter query url tidak ada'],
  [400, 'BLOCKED_HOST', 'URL mengarah ke localhost, jaringan privat, atau alamat yang dicadangkan'],
  [400, 'API_KEY_IN_URL', 'API key dikirim lewat query string — gunakan header'],
  [401, 'MISSING_API_KEY', 'API key tidak dikirim'],
  [401, 'INVALID_API_KEY', 'API key tidak ditemukan'],
  [403, 'API_KEY_REVOKED', 'API key sudah dicabut'],
  [403, 'API_KEY_INACTIVE', 'API key dinonaktifkan'],
  [403, 'API_KEY_EXPIRED', 'API key sudah kedaluwarsa'],
  [404, 'MEDIA_NOT_FOUND', 'Media tidak ada, bersifat privat, atau sudah dihapus'],
  [404, 'NOT_FOUND', 'Rute tidak ditemukan'],
  [429, 'RATE_LIMIT_EXCEEDED', 'Terlalu banyak request untuk key ini dalam satu menit terakhir'],
  [500, 'INTERNAL_ERROR', 'Terjadi kesalahan server yang tidak terduga'],
  [502, 'PROVIDER_ERROR', 'Provider upstream mengembalikan error'],
  [503, 'PROVIDER_NOT_CONFIGURED', 'Belum ada provider yang dikonfigurasi di server untuk endpoint ini'],
  [503, 'PROVIDER_UNAVAILABLE', 'Provider upstream tidak dapat dihubungi'],
  [503, 'DATABASE_UNAVAILABLE', 'Database untuk sementara tidak tersedia'],
  [504, 'PROVIDER_TIMEOUT', 'Provider upstream tidak merespons tepat waktu']
];

async function initDocsPage() {
  const body = document.getElementById('docs-dynamic');
  const nav = document.getElementById('docs-nav-endpoints');
  const meta = await getMeta();
  document.querySelectorAll('[data-base-url]').forEach((el) => { el.textContent = meta.base_url; });
  document.querySelectorAll('[data-rate-limit]').forEach((el) => { el.textContent = meta.rate_limit_per_minute; });
  document.querySelectorAll('[data-max-keys]').forEach((el) => { el.textContent = meta.max_keys_per_user; });

  const err = document.getElementById('error-table');
  if (err) err.innerHTML = ERROR_CODES.map(([s, c, d]) => `<tr><td>${s}</td><td><code class="inline-code">${c}</code></td><td>${escapeHtml(d)}</td></tr>`).join('');

  const ex = document.getElementById('docs-code-examples');
  if (ex) {
    let lang = 'curl';
    const opts = { baseUrl: meta.base_url, route: '/api/v1/tiktok/download', method: 'GET', targetUrl: 'https://vt.tiktok.com/ZSsvQRF7d/' };
    const render = () => {
      ex.innerHTML = `<div class="tabs">${LANGS.map((l) => `<button type="button" class="tab ${l.id === lang ? 'active' : ''}" data-lang="${l.id}">${l.label}</button>`).join('')}</div>${codeBlock(generateCode(lang, opts), LANGS.find((l) => l.id === lang).label)}`;
      icons(ex);
    };
    ex.addEventListener('click', (e) => {
      const t = e.target.closest('[data-lang]');
      if (t) { lang = t.dataset.lang; render(); return; }
      if (e.target.closest('[data-copy-code]')) copyText(generateCode(lang, opts), 'Kode disalin');
    });
    render();
  }

  let catalog;
  try { catalog = await loadCatalog(); } catch (e) { body.innerHTML = `<div class="empty">${escapeHtml(e.message)}</div>`; return; }
  const order = ['tiktok', 'instagram', 'youtube', 'facebook', 'twitter', 'pinterest', 'threads', 'snackvideo', 'capcut', 'spotify', 'media'];
  body.innerHTML = order.map((cat) => {
    const c = catalog.categories.find((x) => x.id === cat);
    const eps = catalog.endpoints.filter((e) => e.category === cat);
    return `<section id="${cat}-endpoints"><h2>Endpoint ${escapeHtml(c.label)}</h2><p>${escapeHtml(c.description)} ${c.active}/${c.total} aktif di server ini.</p>${eps.map((e) => endpointDocHtml(e, catalog.base_url)).join('')}</section>`;
  }).join('');
  nav.innerHTML = order.map((cat) => `<a href="#${cat}-endpoints">${escapeHtml(catalog.categories.find((x) => x.id === cat).label)}</a>`).join('');
  icons(body);
  bindCopyCode(body);

  // highlight current section in the doc nav
  const links = [...document.querySelectorAll('.doc-nav a')];
  const obs = new IntersectionObserver((entries) => {
    entries.forEach((en) => {
      if (en.isIntersecting) links.forEach((a) => a.classList.toggle('active', a.getAttribute('href') === `#${en.target.id}`));
    });
  }, { rootMargin: '-40% 0px -55% 0px' });
  document.querySelectorAll('.doc-body section[id]').forEach((s) => obs.observe(s));
  if (location.hash) document.querySelector(location.hash)?.scrollIntoView();
}

document.addEventListener('DOMContentLoaded', () => {
  const page = document.body.dataset.page;
  if (page === 'endpoints') initEndpointsPage();
  if (page === 'docs') initDocsPage();
});
