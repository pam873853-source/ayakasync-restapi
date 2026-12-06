// X / Twitter adapter: official publish.twitter.com oEmbed (keyless) + external provider for video downloads.
import { createExternalProvider } from './external.js';
import { fetchOEmbed, pickOEmbed } from './oembed.js';
import { ApiError } from '../utils/response.js';

export const TWITTER_DOMAINS = ['twitter.com', 'x.com'];
export const twitterExternal = createExternalProvider('TWITTER', 'twitter');

export const twitterOEmbed = {
  type: 'official-oembed',
  envVars: [],
  isConfigured: () => true,
  info: () => ({ type: 'official-oembed', provider_name: 'X (Twitter) oEmbed', configured: true, requires: [] }),
  async post(url) {
    const u = new URL(url);
    const m = u.pathname.match(/^\/([A-Za-z0-9_]{1,15})\/status(?:es)?\/(\d{1,25})/);
    if (!m) throw new ApiError(400, 'INVALID_URL', 'Masukkan URL postingan seperti https://x.com/user/status/1234567890');
    const canonical = `https://twitter.com/${m[1]}/status/${m[2]}`;
    const o = await fetchOEmbed('https://publish.twitter.com/oembed', canonical, { extraParams: { omit_script: 'true', dnt: 'true' }, allowedDomains: ['twitter.com', 'x.com'], notFoundMessage: 'Postingan tidak ditemukan, sudah dihapus, atau diproteksi' });
    const text = String(o.html || '').replace(/<a[^>]*>(.*?)<\/a>/g, '$1').replace(/<[^>]+>/g, ' ').replace(/&mdash;.*$/s, '').replace(/\s+/g, ' ').trim();
    return { platform: 'twitter', source_url: url, post_id: m[2], username: m[1], text: text || null, ...pickOEmbed(o) };
  }
};
