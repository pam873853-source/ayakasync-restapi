// Single source of truth for every AYAKA API endpoint.
// Each endpoint has its own allowed domains, input definition, provider and handler.
import { tiktokExternal, tiktokOEmbed, TIKTOK_DOMAINS } from './tiktok.js';
import { instagramExternal, INSTAGRAM_DOMAINS } from './instagram.js';
import { youtubeExternal, youtubeOEmbed, youtubeDataApi, YOUTUBE_DOMAINS, extractVideoId } from './youtube.js';
import { facebookExternal, metaOEmbed, FACEBOOK_DOMAINS } from './facebook.js';
import { twitterExternal, twitterOEmbed, TWITTER_DOMAINS } from './twitter.js';
import { pinterestExternal, PINTEREST_DOMAINS } from './pinterest.js';
import { threadsExternal, THREADS_DOMAINS } from './threads.js';
import { snackvideoExternal, SNACKVIDEO_DOMAINS } from './snackvideo.js';
import { capcutExternal, CAPCUT_DOMAINS } from './capcut.js';
import { spotifyOEmbed, SPOTIFY_DOMAINS } from './spotify.js';
import { mediaInspector } from './media.js';
import { ApiError } from '../utils/response.js';

export const CATEGORIES = {
  tiktok: { label: 'TikTok', icon: 'music-2', description: 'Video, audio and creator data from TikTok.' },
  instagram: { label: 'Instagram', icon: 'instagram', description: 'Reels, posts, stories and profiles.' },
  youtube: { label: 'YouTube', icon: 'youtube', description: 'Video info, metadata, thumbnails and media.' },
  facebook: { label: 'Facebook', icon: 'facebook', description: 'Public videos and reels.' },
  twitter: { label: 'Twitter / X', icon: 'twitter', description: 'Post media and information.' },
  pinterest: { label: 'Pinterest', icon: 'image', description: 'Pin images and videos.' },
  threads: { label: 'Threads', icon: 'at-sign', description: 'Media from Threads posts.' },
  snackvideo: { label: 'SnackVideo', icon: 'clapperboard', description: 'SnackVideo downloads.' },
  capcut: { label: 'CapCut', icon: 'scissors', description: 'CapCut template previews.' },
  spotify: { label: 'Spotify', icon: 'disc-3', description: 'Track, album and playlist metadata.' },
  media: { label: 'Media Information', icon: 'file-search', description: 'Inspect any public media URL.' }
};

const requirePath = (re, message) => (url) => { if (!re.test(new URL(url).pathname)) throw new ApiError(400, 'INVALID_URL', message); };

const externalExample = (platform, action, url, media) => ({
  platform, action, source_url: url, provider: `${platform}-external`, media_count: media.length, media,
  result: { '...': 'raw payload returned by the configured provider' }
});

function external(provider, platform, action) {
  return { provider, run: (url) => provider.run(action, url) };
}

const defs = [
  // ---------------- TikTok ----------------
  { slug: 'tiktok-download', name: 'TikTok Downloader', category: 'tiktok', path: '/tiktok/download', ...external(tiktokExternal, 'tiktok', 'download'),
    description: 'Download a TikTok video (all available formats) from a video URL.', domains: TIKTOK_DOMAINS, label: 'TikTok Video URL', example: 'https://vt.tiktok.com/ZSsvQRF7d/',
    sample: (u) => externalExample('tiktok', 'download', u, [{ type: 'video', label: 'play', url: 'https://cdn.example/video.mp4' }, { type: 'audio', label: 'music', url: 'https://cdn.example/sound.mp3' }]) },
  { slug: 'tiktok-nowm', name: 'TikTok Video Without Watermark', category: 'tiktok', path: '/tiktok/nowm', ...external(tiktokExternal, 'tiktok', 'nowm'),
    description: 'Get the no-watermark video source of a TikTok post.', domains: TIKTOK_DOMAINS, label: 'TikTok Video URL', example: 'https://vt.tiktok.com/ZSsvQRF7d/',
    sample: (u) => externalExample('tiktok', 'nowm', u, [{ type: 'video', label: 'nowm', url: 'https://cdn.example/nowm.mp4' }]) },
  { slug: 'tiktok-music', name: 'TikTok Music Downloader', category: 'tiktok', path: '/tiktok/music', ...external(tiktokExternal, 'tiktok', 'music'),
    description: 'Get the original sound/music used in a TikTok post.', domains: TIKTOK_DOMAINS, label: 'TikTok Video URL', example: 'https://vt.tiktok.com/ZSsvQRF7d/',
    sample: (u) => externalExample('tiktok', 'music', u, [{ type: 'audio', label: 'music', url: 'https://cdn.example/sound.mp3' }]) },
  { slug: 'tiktok-mp3', name: 'TikTok MP3 Downloader', category: 'tiktok', path: '/tiktok/mp3', ...external(tiktokExternal, 'tiktok', 'mp3'),
    description: 'Extract the audio track of a TikTok video as MP3.', domains: TIKTOK_DOMAINS, label: 'TikTok Video URL', example: 'https://vt.tiktok.com/ZSsvQRF7d/',
    sample: (u) => externalExample('tiktok', 'mp3', u, [{ type: 'audio', label: 'mp3', url: 'https://cdn.example/audio.mp3' }]) },
  { slug: 'tiktok-info', name: 'TikTok Video Information', category: 'tiktok', path: '/tiktok/info', provider: tiktokOEmbed, run: (u) => tiktokOEmbed.video(u),
    description: 'Official TikTok oEmbed data: title, author, thumbnail and embed HTML.', domains: TIKTOK_DOMAINS, label: 'TikTok Video URL', example: 'https://www.tiktok.com/@scout2015/video/6718335390845095173',
    sample: (u) => ({ platform: 'tiktok', source_url: u, resolved_url: u, video_id: '6718335390845095173', title: 'Scramble up ur name & I’ll try to guess it', author_name: 'Scout, Suki & Stella', author_url: 'https://www.tiktok.com/@scout2015', provider_name: 'TikTok', thumbnail_url: 'https://p16-sign.tiktokcdn-us.com/...', thumbnail_width: 720, thumbnail_height: 1280, type: 'video', html: '<blockquote class="tiktok-embed" ...>' }) },
  { slug: 'tiktok-user', name: 'TikTok User Information', category: 'tiktok', path: '/tiktok/user', provider: tiktokOEmbed, run: (u) => tiktokOEmbed.user(u),
    description: 'Official TikTok creator oEmbed data for a profile URL.', domains: TIKTOK_DOMAINS, label: 'TikTok Profile URL', example: 'https://www.tiktok.com/@tiktok',
    sample: (u) => ({ platform: 'tiktok', source_url: u, username: 'tiktok', display_name: 'TikTok', profile_url: 'https://www.tiktok.com/@tiktok', provider_name: 'TikTok', embed_type: 'profile', html: '<blockquote class="tiktok-embed" ...>' }) },

  // ---------------- Instagram ----------------
  { slug: 'instagram-download', name: 'Instagram Downloader', category: 'instagram', path: '/instagram/download', ...external(instagramExternal, 'instagram', 'download'),
    description: 'Download media (video, photo or carousel) from an Instagram post URL.', domains: INSTAGRAM_DOMAINS, label: 'Instagram Post URL', example: 'https://www.instagram.com/p/C1a2B3c4D5e/',
    validate: requirePath(/^\/(p|reel|reels|tv)\/[A-Za-z0-9_-]+/, 'Provide an Instagram post, reel or tv URL'),
    sample: (u) => externalExample('instagram', 'download', u, [{ type: 'video', label: 'video_url', url: 'https://cdn.example/ig.mp4' }]) },
  { slug: 'instagram-reels', name: 'Instagram Reels Downloader', category: 'instagram', path: '/instagram/reels', ...external(instagramExternal, 'instagram', 'reels'),
    description: 'Download an Instagram Reel.', domains: INSTAGRAM_DOMAINS, label: 'Instagram Reel URL', example: 'https://www.instagram.com/reel/C1a2B3c4D5e/',
    validate: requirePath(/^\/(reel|reels)\/[A-Za-z0-9_-]+/, 'Provide an Instagram reel URL like https://www.instagram.com/reel/CODE/'),
    sample: (u) => externalExample('instagram', 'reels', u, [{ type: 'video', label: 'video_url', url: 'https://cdn.example/reel.mp4' }]) },
  { slug: 'instagram-video', name: 'Instagram Video Downloader', category: 'instagram', path: '/instagram/video', ...external(instagramExternal, 'instagram', 'video'),
    description: 'Download an Instagram video post.', domains: INSTAGRAM_DOMAINS, label: 'Instagram Video URL', example: 'https://www.instagram.com/p/C1a2B3c4D5e/',
    validate: requirePath(/^\/(p|reel|reels|tv)\/[A-Za-z0-9_-]+/, 'Provide an Instagram video post URL'),
    sample: (u) => externalExample('instagram', 'video', u, [{ type: 'video', label: 'video_url', url: 'https://cdn.example/video.mp4' }]) },
  { slug: 'instagram-photo', name: 'Instagram Photo Downloader', category: 'instagram', path: '/instagram/photo', ...external(instagramExternal, 'instagram', 'photo'),
    description: 'Download photos from an Instagram post or carousel.', domains: INSTAGRAM_DOMAINS, label: 'Instagram Photo Post URL', example: 'https://www.instagram.com/p/C1a2B3c4D5e/',
    validate: requirePath(/^\/p\/[A-Za-z0-9_-]+/, 'Provide an Instagram photo post URL like https://www.instagram.com/p/CODE/'),
    sample: (u) => externalExample('instagram', 'photo', u, [{ type: 'image', label: 'image_url', url: 'https://cdn.example/photo.jpg' }]) },
  { slug: 'instagram-story', name: 'Instagram Story Downloader', category: 'instagram', path: '/instagram/story', ...external(instagramExternal, 'instagram', 'story'),
    description: 'Download a public Instagram story.', domains: INSTAGRAM_DOMAINS, label: 'Instagram Story URL', example: 'https://www.instagram.com/stories/instagram/3300000000000000000/',
    validate: requirePath(/^\/stories\/[A-Za-z0-9._]+/, 'Provide an Instagram story URL like https://www.instagram.com/stories/username/ID/'),
    sample: (u) => externalExample('instagram', 'story', u, [{ type: 'video', label: 'video_url', url: 'https://cdn.example/story.mp4' }]) },
  { slug: 'instagram-profile', name: 'Instagram Profile Information', category: 'instagram', path: '/instagram/profile', ...external(instagramExternal, 'instagram', 'profile'),
    description: 'Public profile information for an Instagram account.', domains: INSTAGRAM_DOMAINS, label: 'Instagram Profile URL', example: 'https://www.instagram.com/instagram/',
    validate: requirePath(/^\/[A-Za-z0-9._]{1,30}\/?$/, 'Provide an Instagram profile URL like https://www.instagram.com/username/'),
    sample: (u) => externalExample('instagram', 'profile', u, [{ type: 'image', label: 'profile_pic_url', url: 'https://cdn.example/avatar.jpg' }]) },

  // ---------------- YouTube ----------------
  { slug: 'youtube-info', name: 'YouTube Video Information', category: 'youtube', path: '/youtube/info', provider: youtubeOEmbed, run: (u) => youtubeOEmbed.video(u),
    description: 'Official YouTube oEmbed data (title, channel, thumbnail, embed HTML).', domains: YOUTUBE_DOMAINS, label: 'YouTube Video URL', example: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', validate: extractVideoId,
    sample: (u) => ({ platform: 'youtube', source_url: u, video_id: 'dQw4w9WgXcQ', watch_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', title: 'Rick Astley - Never Gonna Give You Up (Official Video)', author_name: 'Rick Astley', author_url: 'https://www.youtube.com/@RickAstleyYT', provider_name: 'YouTube', thumbnail_url: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg', type: 'video', html: '<iframe ...></iframe>' }) },
  { slug: 'youtube-metadata', name: 'YouTube Video Metadata', category: 'youtube', path: '/youtube/metadata', provider: youtubeDataApi, run: (u) => youtubeDataApi.metadata(u),
    description: 'Full metadata from the official YouTube Data API v3 (stats, duration, tags).', domains: YOUTUBE_DOMAINS, label: 'YouTube Video URL', example: 'https://youtu.be/dQw4w9WgXcQ', validate: extractVideoId,
    sample: (u) => ({ platform: 'youtube', source_url: u, video_id: 'dQw4w9WgXcQ', title: 'Rick Astley - Never Gonna Give You Up (Official Video)', channel_title: 'Rick Astley', published_at: '2009-10-25T06:57:33Z', duration: 'PT3M33S', definition: 'hd', tags: ['rick astley'], statistics: { views: 1600000000, likes: 18000000, comments: 2400000 }, thumbnails: {} }) },
  { slug: 'youtube-thumbnail', name: 'YouTube Thumbnail', category: 'youtube', path: '/youtube/thumbnail', provider: youtubeOEmbed, run: (u) => youtubeOEmbed.thumbnails(u),
    description: 'All thumbnail resolutions of a YouTube video (verified through oEmbed).', domains: YOUTUBE_DOMAINS, label: 'YouTube Video URL', example: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', validate: extractVideoId,
    sample: (u) => ({ platform: 'youtube', source_url: u, video_id: 'dQw4w9WgXcQ', title: 'Rick Astley - Never Gonna Give You Up (Official Video)', thumbnails: [{ quality: 'hqdefault', width: 480, height: 360, url: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg', available: true }] }) },
  { slug: 'youtube-download', name: 'YouTube Downloader', category: 'youtube', path: '/youtube/download', ...external(youtubeExternal, 'youtube', 'download'),
    description: 'Download a YouTube video through a licensed download provider.', domains: YOUTUBE_DOMAINS, label: 'YouTube Video URL', example: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', validate: extractVideoId,
    sample: (u) => externalExample('youtube', 'download', u, [{ type: 'video', label: 'mp4', url: 'https://cdn.example/video.mp4' }]) },
  { slug: 'youtube-mp3', name: 'YouTube MP3', category: 'youtube', path: '/youtube/mp3', ...external(youtubeExternal, 'youtube', 'mp3'),
    description: 'Audio (MP3) of a YouTube video through a licensed provider.', domains: YOUTUBE_DOMAINS, label: 'YouTube Video URL', example: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', validate: extractVideoId,
    sample: (u) => externalExample('youtube', 'mp3', u, [{ type: 'audio', label: 'mp3', url: 'https://cdn.example/audio.mp3' }]) },
  { slug: 'youtube-mp4', name: 'YouTube MP4', category: 'youtube', path: '/youtube/mp4', ...external(youtubeExternal, 'youtube', 'mp4'),
    description: 'Video (MP4) of a YouTube video through a licensed provider.', domains: YOUTUBE_DOMAINS, label: 'YouTube Video URL', example: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', validate: extractVideoId,
    sample: (u) => externalExample('youtube', 'mp4', u, [{ type: 'video', label: 'mp4', url: 'https://cdn.example/video-720p.mp4' }]) },

  // ---------------- Facebook ----------------
  { slug: 'facebook-download', name: 'Facebook Video Downloader', category: 'facebook', path: '/facebook/download', ...external(facebookExternal, 'facebook', 'download'),
    description: 'Download a public Facebook video.', domains: FACEBOOK_DOMAINS, label: 'Facebook Video URL', example: 'https://www.facebook.com/watch/?v=1234567890',
    sample: (u) => externalExample('facebook', 'download', u, [{ type: 'video', label: 'hd', url: 'https://cdn.example/fb-hd.mp4' }, { type: 'video', label: 'sd', url: 'https://cdn.example/fb-sd.mp4' }]) },
  { slug: 'facebook-reels', name: 'Facebook Reels Downloader', category: 'facebook', path: '/facebook/reels', ...external(facebookExternal, 'facebook', 'reels'),
    description: 'Download a public Facebook Reel.', domains: FACEBOOK_DOMAINS, label: 'Facebook Reel URL', example: 'https://www.facebook.com/reel/1234567890',
    sample: (u) => externalExample('facebook', 'reels', u, [{ type: 'video', label: 'hd', url: 'https://cdn.example/reel.mp4' }]) },
  { slug: 'facebook-info', name: 'Facebook Video Information', category: 'facebook', path: '/facebook/info', provider: metaOEmbed, run: (u) => metaOEmbed.video(u),
    description: 'Official Meta oEmbed data for a public Facebook video.', domains: FACEBOOK_DOMAINS, label: 'Facebook Video URL', example: 'https://www.facebook.com/facebook/videos/10153231379946729/',
    sample: (u) => ({ platform: 'facebook', source_url: u, author_name: 'Facebook', provider_name: 'Facebook', type: 'video', width: 500, html: '<div id="fb-root"></div>...' }) },

  // ---------------- Twitter / X ----------------
  { slug: 'twitter-download', name: 'Twitter Video Downloader', category: 'twitter', path: '/twitter/download', ...external(twitterExternal, 'twitter', 'download'),
    description: 'Download video/GIF media from a public X (Twitter) post.', domains: TWITTER_DOMAINS, label: 'X / Twitter Post URL', example: 'https://x.com/NASA/status/1800000000000000000',
    validate: requirePath(/^\/[A-Za-z0-9_]{1,15}\/status(es)?\/\d+/, 'Provide a post URL like https://x.com/user/status/123'),
    sample: (u) => externalExample('twitter', 'download', u, [{ type: 'video', label: 'video_url', url: 'https://video.twimg.com/.../720x1280/video.mp4' }]) },
  { slug: 'twitter-info', name: 'Twitter Media Information', category: 'twitter', path: '/twitter/info', provider: twitterOEmbed, run: (u) => twitterOEmbed.post(u),
    description: 'Official X (Twitter) oEmbed data for a public post.', domains: TWITTER_DOMAINS, label: 'X / Twitter Post URL', example: 'https://twitter.com/jack/status/20',
    sample: (u) => ({ platform: 'twitter', source_url: u, post_id: '20', username: 'jack', text: 'just setting up my twttr', author_name: 'jack', author_url: 'https://twitter.com/jack', provider_name: 'Twitter', type: 'rich', html: '<blockquote class="twitter-tweet">...' }) },

  // ---------------- Pinterest ----------------
  { slug: 'pinterest-image', name: 'Pinterest Image Downloader', category: 'pinterest', path: '/pinterest/image', ...external(pinterestExternal, 'pinterest', 'image'),
    description: 'Download the original image of a Pinterest pin.', domains: PINTEREST_DOMAINS, label: 'Pinterest Pin URL', example: 'https://www.pinterest.com/pin/123456789012345678/',
    sample: (u) => externalExample('pinterest', 'image', u, [{ type: 'image', label: 'image_url', url: 'https://i.pinimg.com/originals/.../image.jpg' }]) },
  { slug: 'pinterest-video', name: 'Pinterest Video Downloader', category: 'pinterest', path: '/pinterest/video', ...external(pinterestExternal, 'pinterest', 'video'),
    description: 'Download the video of a Pinterest pin.', domains: PINTEREST_DOMAINS, label: 'Pinterest Pin URL', example: 'https://pin.it/1AbCdEfGh',
    sample: (u) => externalExample('pinterest', 'video', u, [{ type: 'video', label: 'video_url', url: 'https://v1.pinimg.com/videos/.../720p.mp4' }]) },

  // ---------------- Others ----------------
  { slug: 'threads-download', name: 'Threads Downloader', category: 'threads', path: '/threads/download', ...external(threadsExternal, 'threads', 'download'),
    description: 'Download media from a public Threads post.', domains: THREADS_DOMAINS, label: 'Threads Post URL', example: 'https://www.threads.net/@zuck/post/C1a2B3c4D5e',
    validate: requirePath(/^\/@[A-Za-z0-9._]+\/post\/[A-Za-z0-9_-]+/, 'Provide a Threads post URL like https://www.threads.net/@user/post/CODE'),
    sample: (u) => externalExample('threads', 'download', u, [{ type: 'video', label: 'video_url', url: 'https://cdn.example/threads.mp4' }]) },
  { slug: 'snackvideo-download', name: 'SnackVideo Downloader', category: 'snackvideo', path: '/snackvideo/download', ...external(snackvideoExternal, 'snackvideo', 'download'),
    description: 'Download a SnackVideo video.', domains: SNACKVIDEO_DOMAINS, label: 'SnackVideo URL', example: 'https://s.snackvideo.com/p/AbCdEfGh',
    sample: (u) => externalExample('snackvideo', 'download', u, [{ type: 'video', label: 'video_url', url: 'https://cdn.example/snack.mp4' }]) },
  { slug: 'capcut-template', name: 'CapCut Template Downloader', category: 'capcut', path: '/capcut/template', ...external(capcutExternal, 'capcut', 'template'),
    description: 'Get the preview video and metadata of a CapCut template.', domains: CAPCUT_DOMAINS, label: 'CapCut Template URL', example: 'https://www.capcut.com/template-detail/7300000000000000000',
    sample: (u) => externalExample('capcut', 'template', u, [{ type: 'video', label: 'video_url', url: 'https://cdn.example/template.mp4' }]) },
  { slug: 'spotify-metadata', name: 'Spotify Metadata', category: 'spotify', path: '/spotify/metadata', provider: spotifyOEmbed, run: (u) => spotifyOEmbed.metadata(u),
    description: 'Official Spotify oEmbed metadata for tracks, albums, playlists, shows, episodes.', domains: SPOTIFY_DOMAINS, label: 'Spotify URL', example: 'https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT',
    sample: (u) => ({ platform: 'spotify', source_url: u, content_type: 'track', spotify_id: '4cOdK2wGLETKBW3PvgPWqT', spotify_uri: 'spotify:track:4cOdK2wGLETKBW3PvgPWqT', title: 'Never Gonna Give You Up', provider_name: 'Spotify', thumbnail_url: 'https://image-cdn-ak.spotifycdn.com/...', type: 'rich', iframe_url: 'https://open.spotify.com/embed/track/4cOdK2wGLETKBW3PvgPWqT' }) },
  { slug: 'media-info', name: 'Media Information', category: 'media', path: '/media/info', provider: mediaInspector, run: (u) => mediaInspector.inspect(u),
    description: 'Inspect a public media URL (content-type, size, filename) with SSRF protection.', domains: null, label: 'Public Media URL', example: 'https://upload.wikimedia.org/wikipedia/commons/a/a7/Camponotus_flavomarginatus_ant.jpg',
    sample: (u) => ({ source_url: u, final_url: u, redirects: 0, http_status: 200, reachable: true, content_type: 'image/jpeg', media_kind: 'image', content_length: 1123412, content_length_human: '1.07 MB', filename: 'Camponotus_flavomarginatus_ant.jpg', accept_ranges: 'bytes', last_modified: 'Tue, 01 Jan 2019 00:00:00 GMT', etag: '"abc"', server: 'ATS' }) }
];

export const ENDPOINTS = defs.map((d) => {
  const route = `/api/v1${d.path}`;
  const providerName = d.provider === tiktokOEmbed ? 'tiktok-oembed'
    : d.provider === youtubeOEmbed ? 'youtube-oembed'
    : d.provider === youtubeDataApi ? 'youtube-data-api'
    : d.provider === metaOEmbed ? 'meta-oembed'
    : d.provider === twitterOEmbed ? 'twitter-oembed'
    : d.provider === spotifyOEmbed ? 'spotify-oembed'
    : d.provider === mediaInspector ? 'media-inspector'
    : `${d.category}-external`;
  return {
    slug: d.slug, name: d.name, category: d.category, description: d.description, method: 'GET', path: d.path, route,
    provider: providerName, providerType: d.provider.type, allowedDomains: d.domains, label: d.label, example: d.example,
    validate: d.validate || null, run: d.run,
    isConfigured: () => d.provider.isConfigured(),
    publicProviderInfo: () => d.provider.info(),
    envVars: d.provider.envVars,
    sample: d.sample
  };
});

export const ENDPOINT_BY_SLUG = new Map(ENDPOINTS.map((e) => [e.slug, e]));
export const ENDPOINT_BY_PATH = new Map(ENDPOINTS.map((e) => [e.path, e]));

// Public, non-secret description used by the frontend & docs.
export function describeEndpoint(ep, baseUrl, dbStatus) {
  const configured = ep.isConfigured();
  const status = dbStatus && ['maintenance', 'disabled'].includes(dbStatus) ? dbStatus : configured ? 'active' : 'provider_not_configured';
  return {
    slug: ep.slug, name: ep.name, category: ep.category, category_label: CATEGORIES[ep.category].label, description: ep.description,
    method: ep.method, route: ep.route, request_url: `${baseUrl}${ep.route}`, status, provider: ep.provider, provider_type: ep.providerType,
    required_env: configured ? [] : ep.envVars.filter((v) => !process.env[v]),
    allowed_domains: ep.allowedDomains,
    input: { name: 'url', label: ep.label, placeholder: ep.example, example: ep.example },
    parameters: [{ name: 'url', in: 'query', type: 'string', required: true, description: `${ep.label}${ep.allowedDomains ? ` (domains: ${ep.allowedDomains.join(', ')})` : ' (any public http/https URL)'}` }],
    headers: [
      { name: 'Authorization', value: 'Bearer YOUR_API_KEY', required: true, description: 'AYAKASYNC API key (or use X-API-Key)' },
      { name: 'X-API-Key', value: 'YOUR_API_KEY', required: false, description: 'Alternative to the Authorization header' }
    ],
    example_request: `GET ${baseUrl}${ep.route}?url=${encodeURIComponent(ep.example)}`,
    example_response: { success: true, service: 'AYAKA API', data: ep.sample(ep.example), meta: { request_id: 'req_7f3a9c1e2b4d6f8a0c1e3b5d', response_time: 412 } },
    example_error: configured
      ? { success: false, service: 'AYAKA API', error: { code: 'INVALID_URL', message: 'The provided URL is invalid' }, meta: { request_id: 'req_7f3a9c1e2b4d6f8a0c1e3b5d' } }
      : { success: false, service: 'AYAKA API', error: { code: 'PROVIDER_NOT_CONFIGURED', message: 'No provider is configured for this endpoint on this server.' }, meta: { request_id: 'req_7f3a9c1e2b4d6f8a0c1e3b5d' } }
  };
}
