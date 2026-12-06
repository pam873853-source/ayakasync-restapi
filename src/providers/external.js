// Generic adapter for a licensed third-party downloader provider.
// Configure per platform with env vars (never exposed to the frontend):
//   <PREFIX>_PROVIDER_URL          e.g. https://provider.example.com/v1/tiktok?url={url}&type={action}
//   <PREFIX>_PROVIDER_KEY          secret key (optional — only when the provider needs it)
//   <PREFIX>_PROVIDER_AUTH_HEADER  header name for the key (default: Authorization)
//   <PREFIX>_PROVIDER_AUTH_SCHEME  prefix for the key (default: Bearer, use "none" for raw key)
//   <PREFIX>_PROVIDER_HOST         optional, sent as X-RapidAPI-Host for RapidAPI style providers
//   <PREFIX>_PROVIDER_NAME         optional display name
import { safeFetch } from '../utils/http.js';
import { ApiError } from '../utils/response.js';

const MEDIA_EXT = /\.(mp4|m4a|mp3|webm|mov|m3u8|jpg|jpeg|png|webp|gif|aac|ogg)(\?|$)/i;
const MEDIA_KEYS = /^(play|hdplay|wmplay|nowm|no_watermark|music|audio|mp3|mp4|video|video_url|download|download_url|url|src|image|image_url|thumbnail|cover|hd|sd|link)$/i;

function kindOf(key, url) {
  const s = `${key} ${url}`.toLowerCase();
  if (/mp3|m4a|aac|ogg|music|audio/.test(s)) return 'audio';
  if (/jpg|jpeg|png|webp|gif|image|thumbnail|cover|photo/.test(s)) return 'image';
  return 'video';
}

// Walks an arbitrary provider payload and extracts media links so clients get a predictable "media" array.
export function extractMedia(payload, limit = 30) {
  const found = new Map();
  const walk = (node, key = '', depth = 0) => {
    if (found.size >= limit || depth > 8 || node == null) return;
    if (typeof node === 'string') {
      if (/^https?:\/\//i.test(node) && (MEDIA_EXT.test(node) || MEDIA_KEYS.test(key))) {
        if (!found.has(node)) found.set(node, { type: kindOf(key, node), label: key || 'media', url: node });
      }
      return;
    }
    if (Array.isArray(node)) return node.forEach((v) => walk(v, key, depth + 1));
    if (typeof node === 'object') for (const [k, v] of Object.entries(node)) walk(v, k, depth + 1);
  };
  walk(payload);
  return [...found.values()];
}

export function createExternalProvider(prefix, platform) {
  const env = () => ({
    url: process.env[`${prefix}_PROVIDER_URL`] || '',
    key: process.env[`${prefix}_PROVIDER_KEY`] || '',
    header: process.env[`${prefix}_PROVIDER_AUTH_HEADER`] || 'Authorization',
    scheme: process.env[`${prefix}_PROVIDER_AUTH_SCHEME`] ?? 'Bearer',
    host: process.env[`${prefix}_PROVIDER_HOST`] || '',
    name: process.env[`${prefix}_PROVIDER_NAME`] || `${platform}-external`
  });

  return {
    type: 'external',
    envVars: [`${prefix}_PROVIDER_URL`],
    isConfigured() {
      const { url } = env();
      return /^https:\/\//i.test(url) && url.includes('{url}');
    },
    info() {
      const e = env();
      return { type: 'external', provider_name: e.name, configured: this.isConfigured(), requires: [`${prefix}_PROVIDER_URL`] };
    },
    async run(action, targetUrl) {
      if (!this.isConfigured()) {
        throw new ApiError(503, 'PROVIDER_NOT_CONFIGURED',
          `Belum ada provider unduhan ${platform} yang dikonfigurasi di server ini. Atur ${prefix}_PROVIDER_URL (dan ${prefix}_PROVIDER_KEY jika diperlukan).`);
      }
      const e = env();
      const providerUrl = e.url.replace('{url}', encodeURIComponent(targetUrl)).replace('{action}', encodeURIComponent(action));
      const headers = {};
      if (e.key) headers[e.header] = !e.scheme || e.scheme.toLowerCase() === 'none' ? e.key : `${e.scheme} ${e.key}`;
      if (e.host) headers['X-RapidAPI-Host'] = e.host;

      const r = await safeFetch(providerUrl, { headers, expect: 'json' });
      if (r.status === 429) throw new ApiError(503, 'PROVIDER_RATE_LIMITED', 'Batas request provider upstream telah tercapai');
      if (r.status === 401 || r.status === 403) throw new ApiError(503, 'PROVIDER_AUTH_FAILED', 'Provider upstream menolak kredensial server');
      if (r.status === 404) throw new ApiError(404, 'MEDIA_NOT_FOUND', 'Provider tidak menemukan media untuk URL ini');
      if (!r.ok) throw new ApiError(502, 'PROVIDER_ERROR', `Provider upstream mengembalikan HTTP ${r.status}`);
      const body = r.body;
      const failed = body && typeof body === 'object' && (body.success === false || body.status === 'error' || body.status === false || (typeof body.code === 'number' && body.code < 0));
      if (failed) {
        throw new ApiError(502, 'PROVIDER_ERROR', String(body.message || body.msg || body.error || 'Provider upstream tidak dapat memproses URL ini').slice(0, 200));
      }
      const media = extractMedia(body);
      return { platform, action, source_url: targetUrl, provider: e.name, media_count: media.length, media, result: body };
    }
  };
}
