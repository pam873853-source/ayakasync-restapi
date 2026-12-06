// Generic official oEmbed client.
import { safeFetch } from '../utils/http.js';
import { ApiError } from '../utils/response.js';

export async function fetchOEmbed(endpoint, targetUrl, { extraParams = {}, allowedDomains, notFoundMessage = 'Media tidak ditemukan atau bersifat privat' } = {}) {
  const u = new URL(endpoint);
  u.searchParams.set('url', targetUrl);
  for (const [k, v] of Object.entries(extraParams)) u.searchParams.set(k, v);
  const r = await safeFetch(u.href, { allowedDomains, strictRedirects: true, expect: 'json' });
  if ([400, 401, 403, 404].includes(r.status)) throw new ApiError(404, 'MEDIA_NOT_FOUND', notFoundMessage);
  if (r.status === 429) throw new ApiError(503, 'PROVIDER_RATE_LIMITED', 'Batas request layanan oEmbed resmi telah tercapai');
  if (!r.ok || !r.body || typeof r.body !== 'object' || r.body.raw) throw new ApiError(502, 'PROVIDER_ERROR', `Layanan oEmbed mengembalikan HTTP ${r.status}`);
  if (r.body.status_msg || r.body.code === 400) throw new ApiError(404, 'MEDIA_NOT_FOUND', notFoundMessage);
  return r.body;
}

export function pickOEmbed(o) {
  return {
    title: o.title ?? null,
    author_name: o.author_name ?? null,
    author_url: o.author_url ?? null,
    provider_name: o.provider_name ?? null,
    provider_url: o.provider_url ?? null,
    thumbnail_url: o.thumbnail_url ?? null,
    thumbnail_width: o.thumbnail_width ?? null,
    thumbnail_height: o.thumbnail_height ?? null,
    width: o.width ?? null,
    height: o.height ?? null,
    type: o.type ?? null,
    html: o.html ?? null
  };
}
