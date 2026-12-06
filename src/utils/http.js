// Hardened outbound HTTP client used by providers.
//  - DNS answers are validated at connect time (prevents DNS rebinding to private IPs)
//  - redirects are followed manually and every hop is re-validated
//  - strict timeout and response size limit
import dns from 'node:dns';
import { Agent, fetch } from 'undici';
import config from './config.js';
import { ApiError } from './response.js';
import { isPrivateIp, validateTargetUrl } from './urlSafety.js';

function safeLookup(hostname, options, callback) {
  dns.lookup(hostname, { ...options, all: true, verbatim: true }, (err, addresses) => {
    if (err) return callback(err);
    const list = Array.isArray(addresses) ? addresses : [{ address: addresses, family: options.family || 4 }];
    const bad = list.find((a) => isPrivateIp(a.address));
    if (bad || !list.length) return callback(new Error(`SSRF_BLOCKED:${hostname}`));
    if (options.all) return callback(null, list);
    return callback(null, list[0].address, list[0].family);
  });
}

const agent = new Agent({ connect: { lookup: safeLookup, timeout: 8000 }, headersTimeout: 15000, bodyTimeout: 15000 });

const UA = 'AYAKA-API/1.0 (+https://github.com/ayaka-api)';

/**
 * @param {string} url
 * @param {object} opts { method, headers, allowedDomains (array|null), maxRedirects, timeoutMs, maxBytes, readBody, expect: 'json'|'text'|'none' }
 */
export async function safeFetch(url, opts = {}) {
  const {
    method = 'GET', headers = {}, allowedDomains = null, maxRedirects = 5,
    timeoutMs = config.providerTimeoutMs, maxBytes = config.maxResponseBytes, expect = 'json',
    strictRedirects = false
  } = opts;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let current = validateTargetUrl(url, allowedDomains);
  const hops = [];
  try {
    for (let i = 0; i <= maxRedirects; i += 1) {
      let res;
      try {
        res = await fetch(current.href, {
          method, headers: { 'user-agent': UA, accept: expect === 'json' ? 'application/json' : '*/*', ...headers },
          redirect: 'manual', signal: controller.signal, dispatcher: agent
        });
      } catch (err) {
        const msg = String(err?.cause?.message || err?.message || '');
        if (msg.includes('SSRF_BLOCKED')) throw new ApiError(400, 'BLOCKED_HOST', 'The URL resolves to a private or reserved address');
        if (err?.cause?.code === 'ENOTFOUND') throw new ApiError(400, 'UNRESOLVABLE_HOST', 'The URL host could not be resolved');
        if (err.name === 'AbortError') throw new ApiError(504, 'PROVIDER_TIMEOUT', 'The upstream provider did not respond in time');
        throw new ApiError(503, 'PROVIDER_UNAVAILABLE', 'The upstream provider could not be reached');
      }
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        await res.body?.cancel();
        const next = new URL(res.headers.get('location'), current);
        hops.push(next.href);
        // every redirect hop must stay public (and inside allowed domains when restricted)
        current = validateTargetUrl(next.href, strictRedirects ? allowedDomains : null);
        continue;
      }
      const length = Number(res.headers.get('content-length') || 0);
      if (length && length > maxBytes && expect !== 'none') {
        await res.body?.cancel();
        throw new ApiError(502, 'RESPONSE_TOO_LARGE', 'The upstream response exceeded the size limit');
      }
      let body = null;
      if (expect === 'none') {
        await res.body?.cancel();
      } else {
        const chunks = [];
        let size = 0;
        for await (const chunk of res.body) {
          size += chunk.length;
          if (size > maxBytes) { controller.abort(); throw new ApiError(502, 'RESPONSE_TOO_LARGE', 'The upstream response exceeded the size limit'); }
          chunks.push(chunk);
        }
        const text = Buffer.concat(chunks).toString('utf8');
        if (expect === 'json') {
          try { body = text ? JSON.parse(text) : null; } catch { body = { raw: text.slice(0, 2000) }; }
        } else body = text;
      }
      return { status: res.status, ok: res.ok, headers: res.headers, body, finalUrl: current.href, redirects: hops };
    }
    throw new ApiError(502, 'TOO_MANY_REDIRECTS', 'The URL redirected too many times');
  } finally {
    clearTimeout(timer);
  }
}

// Resolves short links (vt.tiktok.com, pin.it, ...) safely, staying within allowed domains.
export async function resolveRedirects(url, allowedDomains) {
  const r = await safeFetch(url, { method: 'HEAD', allowedDomains, strictRedirects: true, expect: 'none', timeoutMs: 8000 }).catch(() => null);
  if (!r) return url;
  try { validateTargetUrl(r.finalUrl, allowedDomains); return r.finalUrl; } catch { return url; }
}
