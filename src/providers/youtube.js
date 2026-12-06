// YouTube adapter: official oEmbed (keyless), official Data API v3 (YOUTUBE_PROVIDER_KEY),
// and a licensed external provider for MP3/MP4 (YOUTUBE_DOWNLOAD_PROVIDER_URL).
import { createExternalProvider } from './external.js';
import { fetchOEmbed, pickOEmbed } from './oembed.js';
import { safeFetch } from '../utils/http.js';
import { ApiError } from '../utils/response.js';

export const YOUTUBE_DOMAINS = ['youtube.com', 'youtu.be'];
export const youtubeExternal = createExternalProvider('YOUTUBE_DOWNLOAD', 'youtube');

export function extractVideoId(raw) {
  const u = new URL(raw);
  let id = null;
  if (/youtu\.be$/i.test(u.hostname)) id = u.pathname.split('/')[1];
  else if (u.searchParams.get('v')) id = u.searchParams.get('v');
  else {
    const m = u.pathname.match(/^\/(shorts|embed|live|v)\/([^/?#]+)/);
    if (m) id = m[2];
  }
  if (!id || !/^[A-Za-z0-9_-]{11}$/.test(id)) throw new ApiError(400, 'INVALID_URL', 'Tidak ditemukan ID video YouTube yang valid di URL');
  return id;
}

const watchUrl = (id) => `https://www.youtube.com/watch?v=${id}`;

export const youtubeOEmbed = {
  type: 'official-oembed',
  envVars: [],
  isConfigured: () => true,
  info: () => ({ type: 'official-oembed', provider_name: 'YouTube oEmbed', configured: true, requires: [] }),
  async video(url) {
    const id = extractVideoId(url);
    const o = await fetchOEmbed('https://www.youtube.com/oembed', watchUrl(id), { extraParams: { format: 'json' }, allowedDomains: ['youtube.com'] });
    return { platform: 'youtube', source_url: url, video_id: id, watch_url: watchUrl(id), ...pickOEmbed(o) };
  },
  async thumbnails(url) {
    const id = extractVideoId(url);
    const o = await fetchOEmbed('https://www.youtube.com/oembed', watchUrl(id), { extraParams: { format: 'json' }, allowedDomains: ['youtube.com'] });
    const sizes = [
      ['default', 120, 90], ['mqdefault', 320, 180], ['hqdefault', 480, 360], ['sddefault', 640, 480], ['maxresdefault', 1280, 720]
    ];
    const thumbnails = await Promise.all(sizes.map(async ([name, w, h]) => {
      const tUrl = `https://i.ytimg.com/vi/${id}/${name}.jpg`;
      const r = await safeFetch(tUrl, { method: 'HEAD', allowedDomains: ['ytimg.com'], expect: 'none', timeoutMs: 6000 }).catch(() => null);
      return { quality: name, width: w, height: h, url: tUrl, available: Boolean(r && r.ok) };
    }));
    return { platform: 'youtube', source_url: url, video_id: id, title: o.title ?? null, author_name: o.author_name ?? null, thumbnails };
  }
};

export const youtubeDataApi = {
  type: 'official-api',
  envVars: ['YOUTUBE_PROVIDER_KEY'],
  isConfigured: () => Boolean(process.env.YOUTUBE_PROVIDER_KEY),
  info() { return { type: 'official-api', provider_name: 'YouTube Data API v3', configured: this.isConfigured(), requires: ['YOUTUBE_PROVIDER_KEY'] }; },
  async metadata(url) {
    if (!this.isConfigured()) throw new ApiError(503, 'PROVIDER_NOT_CONFIGURED', 'YouTube Data API belum dikonfigurasi. Atur YOUTUBE_PROVIDER_KEY di server.');
    const id = extractVideoId(url);
    const api = new URL('https://www.googleapis.com/youtube/v3/videos');
    api.searchParams.set('part', 'snippet,contentDetails,statistics,status');
    api.searchParams.set('id', id);
    api.searchParams.set('key', process.env.YOUTUBE_PROVIDER_KEY);
    const r = await safeFetch(api.href, { allowedDomains: ['googleapis.com'], expect: 'json' });
    if (r.status === 400 || r.status === 403) throw new ApiError(503, 'PROVIDER_AUTH_FAILED', 'YouTube Data API menolak key server atau kuota terlampaui');
    if (!r.ok) throw new ApiError(502, 'PROVIDER_ERROR', `YouTube Data API mengembalikan HTTP ${r.status}`);
    const item = r.body?.items?.[0];
    if (!item) throw new ApiError(404, 'MEDIA_NOT_FOUND', 'Video YouTube tidak ditemukan atau bersifat privat');
    const s = item.snippet || {};
    return {
      platform: 'youtube', source_url: url, video_id: id, title: s.title, description: s.description,
      channel_id: s.channelId, channel_title: s.channelTitle, published_at: s.publishedAt,
      tags: s.tags || [], category_id: s.categoryId, default_language: s.defaultLanguage ?? null,
      duration: item.contentDetails?.duration, definition: item.contentDetails?.definition, caption: item.contentDetails?.caption,
      privacy_status: item.status?.privacyStatus, embeddable: item.status?.embeddable,
      statistics: {
        views: Number(item.statistics?.viewCount ?? 0), likes: item.statistics?.likeCount != null ? Number(item.statistics.likeCount) : null,
        comments: item.statistics?.commentCount != null ? Number(item.statistics.commentCount) : null
      },
      thumbnails: s.thumbnails || {}
    };
  }
};
