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
  tiktok: { label: 'TikTok', icon: 'music-2', description: 'Data video, audio, dan kreator dari TikTok.' },
  instagram: { label: 'Instagram', icon: 'instagram', description: 'Reels, postingan, story, dan profil.' },
  youtube: { label: 'YouTube', icon: 'youtube', description: 'Info video, metadata, thumbnail, dan media.' },
  facebook: { label: 'Facebook', icon: 'facebook', description: 'Video dan reels publik.' },
  twitter: { label: 'Twitter / X', icon: 'twitter', description: 'Media dan informasi postingan.' },
  pinterest: { label: 'Pinterest', icon: 'image', description: 'Gambar dan video pin.' },
  threads: { label: 'Threads', icon: 'at-sign', description: 'Media dari postingan Threads.' },
  snackvideo: { label: 'SnackVideo', icon: 'clapperboard', description: 'Unduhan SnackVideo.' },
  capcut: { label: 'CapCut', icon: 'scissors', description: 'Pratinjau template CapCut.' },
  spotify: { label: 'Spotify', icon: 'disc-3', description: 'Metadata lagu, album, dan playlist.' },
  media: { label: 'Informasi Media', icon: 'file-search', description: 'Periksa URL media publik apa pun.' }
};

const requirePath = (re, message) => (url) => { if (!re.test(new URL(url).pathname)) throw new ApiError(400, 'INVALID_URL', message); };

const externalExample = (platform, action, url, media) => ({
  platform, action, source_url: url, provider: `${platform}-external`, media_count: media.length, media,
  result: { '...': 'payload mentah dari provider yang dikonfigurasi' }
});

function external(provider, platform, action) {
  return { provider, run: (url) => provider.run(action, url) };
}

const defs = [
  // ---------------- TikTok ----------------
  { slug: 'tiktok-download', name: 'Unduh Video TikTok', category: 'tiktok', path: '/tiktok/download', ...external(tiktokExternal, 'tiktok', 'download'),
    description: 'Unduh video TikTok (semua format yang tersedia) dari URL video.', domains: TIKTOK_DOMAINS, label: 'URL Video TikTok', example: 'https://vt.tiktok.com/ZSsvQRF7d/',
    sample: (u) => externalExample('tiktok', 'download', u, [{ type: 'video', label: 'play', url: 'https://cdn.example/video.mp4' }, { type: 'audio', label: 'music', url: 'https://cdn.example/sound.mp3' }]) },
  { slug: 'tiktok-nowm', name: 'Video TikTok Tanpa Watermark', category: 'tiktok', path: '/tiktok/nowm', ...external(tiktokExternal, 'tiktok', 'nowm'),
    description: 'Ambil sumber video tanpa watermark dari postingan TikTok.', domains: TIKTOK_DOMAINS, label: 'URL Video TikTok', example: 'https://vt.tiktok.com/ZSsvQRF7d/',
    sample: (u) => externalExample('tiktok', 'nowm', u, [{ type: 'video', label: 'nowm', url: 'https://cdn.example/nowm.mp4' }]) },
  { slug: 'tiktok-music', name: 'Unduh Musik TikTok', category: 'tiktok', path: '/tiktok/music', ...external(tiktokExternal, 'tiktok', 'music'),
    description: 'Ambil suara/musik asli yang dipakai di postingan TikTok.', domains: TIKTOK_DOMAINS, label: 'URL Video TikTok', example: 'https://vt.tiktok.com/ZSsvQRF7d/',
    sample: (u) => externalExample('tiktok', 'music', u, [{ type: 'audio', label: 'music', url: 'https://cdn.example/sound.mp3' }]) },
  { slug: 'tiktok-mp3', name: 'Unduh MP3 TikTok', category: 'tiktok', path: '/tiktok/mp3', ...external(tiktokExternal, 'tiktok', 'mp3'),
    description: 'Ambil audio dari video TikTok dalam format MP3.', domains: TIKTOK_DOMAINS, label: 'URL Video TikTok', example: 'https://vt.tiktok.com/ZSsvQRF7d/',
    sample: (u) => externalExample('tiktok', 'mp3', u, [{ type: 'audio', label: 'mp3', url: 'https://cdn.example/audio.mp3' }]) },
  { slug: 'tiktok-info', name: 'Informasi Video TikTok', category: 'tiktok', path: '/tiktok/info', provider: tiktokOEmbed, run: (u) => tiktokOEmbed.video(u),
    description: 'Data oEmbed resmi TikTok: judul, pembuat, thumbnail, dan HTML embed.', domains: TIKTOK_DOMAINS, label: 'URL Video TikTok', example: 'https://www.tiktok.com/@scout2015/video/6718335390845095173',
    sample: (u) => ({ platform: 'tiktok', source_url: u, resolved_url: u, video_id: '6718335390845095173', title: 'Scramble up ur name & I’ll try to guess it', author_name: 'Scout, Suki & Stella', author_url: 'https://www.tiktok.com/@scout2015', provider_name: 'TikTok', thumbnail_url: 'https://p16-sign.tiktokcdn-us.com/...', thumbnail_width: 720, thumbnail_height: 1280, type: 'video', html: '<blockquote class="tiktok-embed" ...>' }) },
  { slug: 'tiktok-user', name: 'Informasi Pengguna TikTok', category: 'tiktok', path: '/tiktok/user', provider: tiktokOEmbed, run: (u) => tiktokOEmbed.user(u),
    description: 'Data oEmbed resmi kreator TikTok untuk URL profil.', domains: TIKTOK_DOMAINS, label: 'URL Profil TikTok', example: 'https://www.tiktok.com/@tiktok',
    sample: (u) => ({ platform: 'tiktok', source_url: u, username: 'tiktok', display_name: 'TikTok', profile_url: 'https://www.tiktok.com/@tiktok', provider_name: 'TikTok', embed_type: 'profile', html: '<blockquote class="tiktok-embed" ...>' }) },

  // ---------------- Instagram ----------------
  { slug: 'instagram-download', name: 'Unduh Instagram', category: 'instagram', path: '/instagram/download', ...external(instagramExternal, 'instagram', 'download'),
    description: 'Unduh media (video, foto, atau carousel) dari URL postingan Instagram.', domains: INSTAGRAM_DOMAINS, label: 'URL Postingan Instagram', example: 'https://www.instagram.com/p/C1a2B3c4D5e/',
    validate: requirePath(/^\/(p|reel|reels|tv)\/[A-Za-z0-9_-]+/, 'Masukkan URL postingan, reel, atau tv Instagram'),
    sample: (u) => externalExample('instagram', 'download', u, [{ type: 'video', label: 'video_url', url: 'https://cdn.example/ig.mp4' }]) },
  { slug: 'instagram-reels', name: 'Unduh Reels Instagram', category: 'instagram', path: '/instagram/reels', ...external(instagramExternal, 'instagram', 'reels'),
    description: 'Unduh Reel Instagram.', domains: INSTAGRAM_DOMAINS, label: 'URL Reel Instagram', example: 'https://www.instagram.com/reel/C1a2B3c4D5e/',
    validate: requirePath(/^\/(reel|reels)\/[A-Za-z0-9_-]+/, 'Masukkan URL reel Instagram seperti https://www.instagram.com/reel/KODE/'),
    sample: (u) => externalExample('instagram', 'reels', u, [{ type: 'video', label: 'video_url', url: 'https://cdn.example/reel.mp4' }]) },
  { slug: 'instagram-video', name: 'Unduh Video Instagram', category: 'instagram', path: '/instagram/video', ...external(instagramExternal, 'instagram', 'video'),
    description: 'Unduh postingan video Instagram.', domains: INSTAGRAM_DOMAINS, label: 'URL Video Instagram', example: 'https://www.instagram.com/p/C1a2B3c4D5e/',
    validate: requirePath(/^\/(p|reel|reels|tv)\/[A-Za-z0-9_-]+/, 'Masukkan URL postingan video Instagram'),
    sample: (u) => externalExample('instagram', 'video', u, [{ type: 'video', label: 'video_url', url: 'https://cdn.example/video.mp4' }]) },
  { slug: 'instagram-photo', name: 'Unduh Foto Instagram', category: 'instagram', path: '/instagram/photo', ...external(instagramExternal, 'instagram', 'photo'),
    description: 'Unduh foto dari postingan atau carousel Instagram.', domains: INSTAGRAM_DOMAINS, label: 'URL Postingan Foto Instagram', example: 'https://www.instagram.com/p/C1a2B3c4D5e/',
    validate: requirePath(/^\/p\/[A-Za-z0-9_-]+/, 'Masukkan URL postingan foto Instagram seperti https://www.instagram.com/p/KODE/'),
    sample: (u) => externalExample('instagram', 'photo', u, [{ type: 'image', label: 'image_url', url: 'https://cdn.example/photo.jpg' }]) },
  { slug: 'instagram-story', name: 'Unduh Story Instagram', category: 'instagram', path: '/instagram/story', ...external(instagramExternal, 'instagram', 'story'),
    description: 'Unduh story Instagram publik.', domains: INSTAGRAM_DOMAINS, label: 'URL Story Instagram', example: 'https://www.instagram.com/stories/instagram/3300000000000000000/',
    validate: requirePath(/^\/stories\/[A-Za-z0-9._]+/, 'Masukkan URL story Instagram seperti https://www.instagram.com/stories/username/ID/'),
    sample: (u) => externalExample('instagram', 'story', u, [{ type: 'video', label: 'video_url', url: 'https://cdn.example/story.mp4' }]) },
  { slug: 'instagram-profile', name: 'Informasi Profil Instagram', category: 'instagram', path: '/instagram/profile', ...external(instagramExternal, 'instagram', 'profile'),
    description: 'Informasi profil publik akun Instagram.', domains: INSTAGRAM_DOMAINS, label: 'URL Profil Instagram', example: 'https://www.instagram.com/instagram/',
    validate: requirePath(/^\/[A-Za-z0-9._]{1,30}\/?$/, 'Masukkan URL profil Instagram seperti https://www.instagram.com/username/'),
    sample: (u) => externalExample('instagram', 'profile', u, [{ type: 'image', label: 'profile_pic_url', url: 'https://cdn.example/avatar.jpg' }]) },

  // ---------------- YouTube ----------------
  { slug: 'youtube-info', name: 'Informasi Video YouTube', category: 'youtube', path: '/youtube/info', provider: youtubeOEmbed, run: (u) => youtubeOEmbed.video(u),
    description: 'Data oEmbed resmi YouTube (judul, channel, thumbnail, HTML embed).', domains: YOUTUBE_DOMAINS, label: 'URL Video YouTube', example: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', validate: extractVideoId,
    sample: (u) => ({ platform: 'youtube', source_url: u, video_id: 'dQw4w9WgXcQ', watch_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', title: 'Rick Astley - Never Gonna Give You Up (Official Video)', author_name: 'Rick Astley', author_url: 'https://www.youtube.com/@RickAstleyYT', provider_name: 'YouTube', thumbnail_url: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg', type: 'video', html: '<iframe ...></iframe>' }) },
  { slug: 'youtube-metadata', name: 'Metadata Video YouTube', category: 'youtube', path: '/youtube/metadata', provider: youtubeDataApi, run: (u) => youtubeDataApi.metadata(u),
    description: 'Metadata lengkap dari YouTube Data API v3 resmi (statistik, durasi, tag).', domains: YOUTUBE_DOMAINS, label: 'URL Video YouTube', example: 'https://youtu.be/dQw4w9WgXcQ', validate: extractVideoId,
    sample: (u) => ({ platform: 'youtube', source_url: u, video_id: 'dQw4w9WgXcQ', title: 'Rick Astley - Never Gonna Give You Up (Official Video)', channel_title: 'Rick Astley', published_at: '2009-10-25T06:57:33Z', duration: 'PT3M33S', definition: 'hd', tags: ['rick astley'], statistics: { views: 1600000000, likes: 18000000, comments: 2400000 }, thumbnails: {} }) },
  { slug: 'youtube-thumbnail', name: 'Thumbnail YouTube', category: 'youtube', path: '/youtube/thumbnail', provider: youtubeOEmbed, run: (u) => youtubeOEmbed.thumbnails(u),
    description: 'Semua resolusi thumbnail video YouTube (diverifikasi lewat oEmbed).', domains: YOUTUBE_DOMAINS, label: 'URL Video YouTube', example: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', validate: extractVideoId,
    sample: (u) => ({ platform: 'youtube', source_url: u, video_id: 'dQw4w9WgXcQ', title: 'Rick Astley - Never Gonna Give You Up (Official Video)', thumbnails: [{ quality: 'hqdefault', width: 480, height: 360, url: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg', available: true }] }) },
  { slug: 'youtube-download', name: 'Unduh Video YouTube', category: 'youtube', path: '/youtube/download', ...external(youtubeExternal, 'youtube', 'download'),
    description: 'Unduh video YouTube melalui provider unduhan berlisensi.', domains: YOUTUBE_DOMAINS, label: 'URL Video YouTube', example: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', validate: extractVideoId,
    sample: (u) => externalExample('youtube', 'download', u, [{ type: 'video', label: 'mp4', url: 'https://cdn.example/video.mp4' }]) },
  { slug: 'youtube-mp3', name: 'YouTube MP3', category: 'youtube', path: '/youtube/mp3', ...external(youtubeExternal, 'youtube', 'mp3'),
    description: 'Audio (MP3) video YouTube melalui provider berlisensi.', domains: YOUTUBE_DOMAINS, label: 'URL Video YouTube', example: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', validate: extractVideoId,
    sample: (u) => externalExample('youtube', 'mp3', u, [{ type: 'audio', label: 'mp3', url: 'https://cdn.example/audio.mp3' }]) },
  { slug: 'youtube-mp4', name: 'YouTube MP4', category: 'youtube', path: '/youtube/mp4', ...external(youtubeExternal, 'youtube', 'mp4'),
    description: 'Video (MP4) video YouTube melalui provider berlisensi.', domains: YOUTUBE_DOMAINS, label: 'URL Video YouTube', example: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', validate: extractVideoId,
    sample: (u) => externalExample('youtube', 'mp4', u, [{ type: 'video', label: 'mp4', url: 'https://cdn.example/video-720p.mp4' }]) },

  // ---------------- Facebook ----------------
  { slug: 'facebook-download', name: 'Unduh Video Facebook', category: 'facebook', path: '/facebook/download', ...external(facebookExternal, 'facebook', 'download'),
    description: 'Unduh video Facebook publik.', domains: FACEBOOK_DOMAINS, label: 'URL Video Facebook', example: 'https://www.facebook.com/watch/?v=1234567890',
    sample: (u) => externalExample('facebook', 'download', u, [{ type: 'video', label: 'hd', url: 'https://cdn.example/fb-hd.mp4' }, { type: 'video', label: 'sd', url: 'https://cdn.example/fb-sd.mp4' }]) },
  { slug: 'facebook-reels', name: 'Unduh Reels Facebook', category: 'facebook', path: '/facebook/reels', ...external(facebookExternal, 'facebook', 'reels'),
    description: 'Unduh Reel Facebook publik.', domains: FACEBOOK_DOMAINS, label: 'URL Reel Facebook', example: 'https://www.facebook.com/reel/1234567890',
    sample: (u) => externalExample('facebook', 'reels', u, [{ type: 'video', label: 'hd', url: 'https://cdn.example/reel.mp4' }]) },
  { slug: 'facebook-info', name: 'Informasi Video Facebook', category: 'facebook', path: '/facebook/info', provider: metaOEmbed, run: (u) => metaOEmbed.video(u),
    description: 'Data oEmbed resmi Meta untuk video Facebook publik.', domains: FACEBOOK_DOMAINS, label: 'URL Video Facebook', example: 'https://www.facebook.com/facebook/videos/10153231379946729/',
    sample: (u) => ({ platform: 'facebook', source_url: u, author_name: 'Facebook', provider_name: 'Facebook', type: 'video', width: 500, html: '<div id="fb-root"></div>...' }) },

  // ---------------- Twitter / X ----------------
  { slug: 'twitter-download', name: 'Unduh Video Twitter', category: 'twitter', path: '/twitter/download', ...external(twitterExternal, 'twitter', 'download'),
    description: 'Unduh media video/GIF dari postingan X (Twitter) publik.', domains: TWITTER_DOMAINS, label: 'URL Postingan X / Twitter', example: 'https://x.com/NASA/status/1800000000000000000',
    validate: requirePath(/^\/[A-Za-z0-9_]{1,15}\/status(es)?\/\d+/, 'Masukkan URL postingan seperti https://x.com/user/status/123'),
    sample: (u) => externalExample('twitter', 'download', u, [{ type: 'video', label: 'video_url', url: 'https://video.twimg.com/.../720x1280/video.mp4' }]) },
  { slug: 'twitter-info', name: 'Informasi Media Twitter', category: 'twitter', path: '/twitter/info', provider: twitterOEmbed, run: (u) => twitterOEmbed.post(u),
    description: 'Data oEmbed resmi X (Twitter) untuk postingan publik.', domains: TWITTER_DOMAINS, label: 'URL Postingan X / Twitter', example: 'https://twitter.com/jack/status/20',
    sample: (u) => ({ platform: 'twitter', source_url: u, post_id: '20', username: 'jack', text: 'just setting up my twttr', author_name: 'jack', author_url: 'https://twitter.com/jack', provider_name: 'Twitter', type: 'rich', html: '<blockquote class="twitter-tweet">...' }) },

  // ---------------- Pinterest ----------------
  { slug: 'pinterest-image', name: 'Unduh Gambar Pinterest', category: 'pinterest', path: '/pinterest/image', ...external(pinterestExternal, 'pinterest', 'image'),
    description: 'Unduh gambar asli dari pin Pinterest.', domains: PINTEREST_DOMAINS, label: 'URL Pin Pinterest', example: 'https://www.pinterest.com/pin/123456789012345678/',
    sample: (u) => externalExample('pinterest', 'image', u, [{ type: 'image', label: 'image_url', url: 'https://i.pinimg.com/originals/.../image.jpg' }]) },
  { slug: 'pinterest-video', name: 'Unduh Video Pinterest', category: 'pinterest', path: '/pinterest/video', ...external(pinterestExternal, 'pinterest', 'video'),
    description: 'Unduh video dari pin Pinterest.', domains: PINTEREST_DOMAINS, label: 'URL Pin Pinterest', example: 'https://pin.it/1AbCdEfGh',
    sample: (u) => externalExample('pinterest', 'video', u, [{ type: 'video', label: 'video_url', url: 'https://v1.pinimg.com/videos/.../720p.mp4' }]) },

  // ---------------- Others ----------------
  { slug: 'threads-download', name: 'Unduh Threads', category: 'threads', path: '/threads/download', ...external(threadsExternal, 'threads', 'download'),
    description: 'Unduh media dari postingan Threads publik.', domains: THREADS_DOMAINS, label: 'URL Postingan Threads', example: 'https://www.threads.net/@zuck/post/C1a2B3c4D5e',
    validate: requirePath(/^\/@[A-Za-z0-9._]+\/post\/[A-Za-z0-9_-]+/, 'Masukkan URL postingan Threads seperti https://www.threads.net/@user/post/KODE'),
    sample: (u) => externalExample('threads', 'download', u, [{ type: 'video', label: 'video_url', url: 'https://cdn.example/threads.mp4' }]) },
  { slug: 'snackvideo-download', name: 'Unduh SnackVideo', category: 'snackvideo', path: '/snackvideo/download', ...external(snackvideoExternal, 'snackvideo', 'download'),
    description: 'Unduh video SnackVideo.', domains: SNACKVIDEO_DOMAINS, label: 'URL SnackVideo', example: 'https://s.snackvideo.com/p/AbCdEfGh',
    sample: (u) => externalExample('snackvideo', 'download', u, [{ type: 'video', label: 'video_url', url: 'https://cdn.example/snack.mp4' }]) },
  { slug: 'capcut-template', name: 'Unduh Template CapCut', category: 'capcut', path: '/capcut/template', ...external(capcutExternal, 'capcut', 'template'),
    description: 'Ambil video pratinjau dan metadata template CapCut.', domains: CAPCUT_DOMAINS, label: 'URL Template CapCut', example: 'https://www.capcut.com/template-detail/7300000000000000000',
    sample: (u) => externalExample('capcut', 'template', u, [{ type: 'video', label: 'video_url', url: 'https://cdn.example/template.mp4' }]) },
  { slug: 'spotify-metadata', name: 'Metadata Spotify', category: 'spotify', path: '/spotify/metadata', provider: spotifyOEmbed, run: (u) => spotifyOEmbed.metadata(u),
    description: 'Metadata oEmbed resmi Spotify untuk lagu, album, playlist, acara, dan episode.', domains: SPOTIFY_DOMAINS, label: 'URL Spotify', example: 'https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT',
    sample: (u) => ({ platform: 'spotify', source_url: u, content_type: 'track', spotify_id: '4cOdK2wGLETKBW3PvgPWqT', spotify_uri: 'spotify:track:4cOdK2wGLETKBW3PvgPWqT', title: 'Never Gonna Give You Up', provider_name: 'Spotify', thumbnail_url: 'https://image-cdn-ak.spotifycdn.com/...', type: 'rich', iframe_url: 'https://open.spotify.com/embed/track/4cOdK2wGLETKBW3PvgPWqT' }) },
  { slug: 'media-info', name: 'Informasi Media', category: 'media', path: '/media/info', provider: mediaInspector, run: (u) => mediaInspector.inspect(u),
    description: 'Periksa URL media publik (content-type, ukuran, nama file) dengan perlindungan SSRF.', domains: null, label: 'URL Media Publik', example: 'https://upload.wikimedia.org/wikipedia/commons/a/a7/Camponotus_flavomarginatus_ant.jpg',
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
    parameters: [{ name: 'url', in: 'query', type: 'string', required: true, description: `${ep.label}${ep.allowedDomains ? ` (domain: ${ep.allowedDomains.join(', ')})` : ' (URL http/https publik apa pun)'}` }],
    headers: [
      { name: 'Authorization', value: 'Bearer API_KEY_ANDA', required: true, description: 'API key AYAKASYNC (atau gunakan X-API-Key)' },
      { name: 'X-API-Key', value: 'API_KEY_ANDA', required: false, description: 'Alternatif untuk header Authorization' }
    ],
    example_request: `GET ${baseUrl}${ep.route}?url=${encodeURIComponent(ep.example)}`,
    example_response: { success: true, service: 'AYAKA API', data: ep.sample(ep.example), meta: { request_id: 'req_7f3a9c1e2b4d6f8a0c1e3b5d', response_time: 412 } },
    example_error: configured
      ? { success: false, service: 'AYAKA API', error: { code: 'INVALID_URL', message: 'URL yang diberikan tidak valid' }, meta: { request_id: 'req_7f3a9c1e2b4d6f8a0c1e3b5d' } }
      : { success: false, service: 'AYAKA API', error: { code: 'PROVIDER_NOT_CONFIGURED', message: 'Belum ada provider yang dikonfigurasi untuk endpoint ini di server ini.' }, meta: { request_id: 'req_7f3a9c1e2b4d6f8a0c1e3b5d' } }
  };
}
