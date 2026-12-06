// TikTok adapter: official oEmbed for info, licensed external provider for downloads.
import { createExternalProvider } from './external.js';
import { fetchOEmbed, pickOEmbed } from './oembed.js';
import { resolveRedirects } from '../utils/http.js';
import { ApiError } from '../utils/response.js';

export const TIKTOK_DOMAINS = ['tiktok.com'];
export const tiktokExternal = createExternalProvider('TIKTOK', 'tiktok');

async function canonical(url) {
  const host = new URL(url).hostname;
  if (/^(vt|vm)\./i.test(host) || /\/t\//.test(new URL(url).pathname)) return resolveRedirects(url, TIKTOK_DOMAINS);
  return url;
}

export const tiktokOEmbed = {
  type: 'official-oembed',
  envVars: [],
  isConfigured: () => true,
  info: () => ({ type: 'official-oembed', provider_name: 'TikTok oEmbed', configured: true, requires: [] }),
  async video(url) {
    const resolved = await canonical(url);
    const o = await fetchOEmbed('https://www.tiktok.com/oembed', resolved, { allowedDomains: ['tiktok.com'] });
    const id = (resolved.match(/\/video\/(\d+)/) || [])[1] || o.embed_product_id || null;
    const player = (String(o.html || '').match(/src="(https:\/\/www\.tiktok\.com\/player\/[^"]+)"/) || [])[1] || null;
    return {
      platform: 'tiktok', source_url: url, resolved_url: resolved, video_id: id, ...pickOEmbed(o),
      author_unique_id: o.author_unique_id ?? null, embed_type: o.embed_type ?? null,
      player_url: player ? player.replace(/&amp;/g, '&') : null
    };
  },
  async user(url) {
    const resolved = await canonical(url);
    const m = new URL(resolved).pathname.match(/^\/@([A-Za-z0-9._]{1,40})\/?$/);
    if (!m) throw new ApiError(400, 'INVALID_URL', 'Masukkan URL profil TikTok seperti https://www.tiktok.com/@username');
    const o = await fetchOEmbed('https://www.tiktok.com/oembed', `https://www.tiktok.com/@${m[1]}`, { allowedDomains: ['tiktok.com'], notFoundMessage: 'Akun TikTok tidak ditemukan atau bersifat privat' });
    return {
      platform: 'tiktok', source_url: url, username: m[1],
      display_name: o.author_name ?? o.title ?? null,
      profile_url: o.author_url ?? `https://www.tiktok.com/@${m[1]}`,
      provider_name: o.provider_name ?? 'TikTok', embed_type: o.embed_type ?? null, html: o.html ?? null
    };
  }
};
