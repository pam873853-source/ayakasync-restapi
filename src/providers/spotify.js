// Spotify adapter: official open.spotify.com oEmbed (keyless).
import { fetchOEmbed, pickOEmbed } from './oembed.js';
import { resolveRedirects } from '../utils/http.js';
import { ApiError } from '../utils/response.js';

export const SPOTIFY_DOMAINS = ['open.spotify.com', 'spotify.link'];

export const spotifyOEmbed = {
  type: 'official-oembed',
  envVars: [],
  isConfigured: () => true,
  info: () => ({ type: 'official-oembed', provider_name: 'Spotify oEmbed', configured: true, requires: [] }),
  async metadata(url) {
    let resolved = url;
    if (/spotify\.link$/i.test(new URL(url).hostname)) resolved = await resolveRedirects(url, SPOTIFY_DOMAINS);
    const m = new URL(resolved).pathname.match(/\/(track|album|playlist|artist|show|episode)\/([A-Za-z0-9]{22})/);
    if (!m) throw new ApiError(400, 'INVALID_URL', 'Masukkan URL lagu, album, playlist, artis, acara, atau episode Spotify');
    const o = await fetchOEmbed('https://open.spotify.com/oembed', `https://open.spotify.com/${m[1]}/${m[2]}`, { allowedDomains: ['spotify.com'] });
    return { platform: 'spotify', source_url: url, content_type: m[1], spotify_id: m[2], spotify_uri: `spotify:${m[1]}:${m[2]}`, ...pickOEmbed(o), iframe_url: o.iframe_url ?? null };
  }
};
