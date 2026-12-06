// Facebook adapter: official Meta oEmbed (requires META_OEMBED_ACCESS_TOKEN = "app_id|client_token")
// and a licensed external provider for downloads (FACEBOOK_PROVIDER_URL).
import { createExternalProvider } from './external.js';
import { pickOEmbed } from './oembed.js';
import { safeFetch } from '../utils/http.js';
import { ApiError } from '../utils/response.js';

export const FACEBOOK_DOMAINS = ['facebook.com', 'fb.watch', 'fb.com'];
export const facebookExternal = createExternalProvider('FACEBOOK', 'facebook');

export const metaOEmbed = {
  type: 'official-oembed',
  envVars: ['META_OEMBED_ACCESS_TOKEN'],
  isConfigured: () => Boolean(process.env.META_OEMBED_ACCESS_TOKEN),
  info() { return { type: 'official-oembed', provider_name: 'Meta oEmbed (Graph API)', configured: this.isConfigured(), requires: ['META_OEMBED_ACCESS_TOKEN'] }; },
  async video(url) {
    if (!this.isConfigured()) throw new ApiError(503, 'PROVIDER_NOT_CONFIGURED', 'Meta oEmbed is not configured. Set META_OEMBED_ACCESS_TOKEN on the server.');
    const api = new URL('https://graph.facebook.com/v19.0/oembed_video');
    api.searchParams.set('url', url);
    api.searchParams.set('access_token', process.env.META_OEMBED_ACCESS_TOKEN);
    const r = await safeFetch(api.href, { allowedDomains: ['facebook.com'], expect: 'json' });
    if (r.status === 400 || r.status === 404) throw new ApiError(404, 'MEDIA_NOT_FOUND', 'The Facebook video was not found or is not public');
    if (r.status === 401 || r.status === 403) throw new ApiError(503, 'PROVIDER_AUTH_FAILED', 'Meta rejected the server access token');
    if (!r.ok) throw new ApiError(502, 'PROVIDER_ERROR', `Meta oEmbed returned HTTP ${r.status}`);
    return { platform: 'facebook', source_url: url, ...pickOEmbed(r.body) };
  }
};
