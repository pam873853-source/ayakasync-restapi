// Media Information inspector — reads only response headers of a public URL.
// It never streams the file back to the client, so it cannot be abused as an open proxy.
import { safeFetch } from '../utils/http.js';

function filenameFrom(headers, finalUrl) {
  const cd = headers.get('content-disposition') || '';
  const m = cd.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);
  if (m) return decodeURIComponent(m[1]);
  const last = new URL(finalUrl).pathname.split('/').filter(Boolean).pop();
  return last ? decodeURIComponent(last).slice(0, 200) : null;
}

export const mediaInspector = {
  type: 'internal',
  envVars: [],
  isConfigured: () => true,
  info: () => ({ type: 'internal', provider_name: 'AYAKA Media Inspector', configured: true, requires: [] }),
  async inspect(url) {
    let r = await safeFetch(url, { method: 'HEAD', expect: 'none', timeoutMs: 10000 });
    if ([403, 405, 501].includes(r.status)) {
      r = await safeFetch(url, { method: 'GET', headers: { range: 'bytes=0-0' }, expect: 'none', timeoutMs: 10000 });
    }
    const h = r.headers;
    const type = (h.get('content-type') || '').split(';')[0].trim() || null;
    let size = Number(h.get('content-length')) || null;
    const range = h.get('content-range');
    if (range && /\/(\d+)$/.test(range)) size = Number(range.match(/\/(\d+)$/)[1]);
    const kind = type ? (type.startsWith('video/') ? 'video' : type.startsWith('audio/') ? 'audio' : type.startsWith('image/') ? 'image' : type.includes('mpegurl') ? 'stream' : 'other') : 'unknown';
    return {
      source_url: url, final_url: r.finalUrl, redirects: r.redirects.length, http_status: r.status, reachable: r.status < 400,
      content_type: type, media_kind: kind, content_length: size,
      content_length_human: size ? `${(size / 1024 / 1024).toFixed(2)} MB` : null,
      filename: filenameFrom(h, r.finalUrl), accept_ranges: h.get('accept-ranges') || null,
      last_modified: h.get('last-modified') || null, etag: h.get('etag') || null, server: h.get('server') || null
    };
  }
};
