-- =====================================================================
--  AYAKA API — Complete database schema (single file)
--  Target  : Neon Serverless PostgreSQL (PostgreSQL 14+)
--  Usage   : paste the whole file into the Neon SQL Editor and run it,
--            or run `npm run db:schema` with DATABASE_URL configured.
--  The script is idempotent: it can be executed multiple times safely.
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;   -- gen_random_uuid() on older PG versions

-- ---------------------------------------------------------------------
--  Shared trigger function: keeps updated_at in sync
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ayaka_set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ---------------------------------------------------------------------
--  1. users
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name            VARCHAR(80)  NOT NULL,
  email           VARCHAR(254) NOT NULL,
  password_hash   TEXT,                       -- NULL for GitHub-only accounts
  avatar_url      TEXT,
  username        VARCHAR(40),
  bio             VARCHAR(300),
  avatar_data     BYTEA,
  avatar_mime     VARCHAR(30),
  github_id       BIGINT,
  github_login    VARCHAR(60),
  role            VARCHAR(20)  NOT NULL DEFAULT 'user',
  email_verified  BOOLEAN      NOT NULL DEFAULT FALSE,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  CONSTRAINT users_email_unique UNIQUE (email),
  CONSTRAINT users_email_lowercase CHECK (email = LOWER(email)),
  CONSTRAINT users_role_check CHECK (role IN ('user', 'admin')),
  CONSTRAINT users_name_length CHECK (char_length(name) BETWEEN 2 AND 80)
);

-- Upgrades for databases created with an earlier version of this schema (idempotent).
ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS username     VARCHAR(40);
ALTER TABLE users ADD COLUMN IF NOT EXISTS bio          VARCHAR(300);
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_data  BYTEA;
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_mime  VARCHAR(30);
ALTER TABLE users ADD COLUMN IF NOT EXISTS github_id    BIGINT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS github_login VARCHAR(60);
CREATE UNIQUE INDEX IF NOT EXISTS users_username_lower_unique ON users (LOWER(username)) WHERE username IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS users_github_id_unique ON users (github_id) WHERE github_id IS NOT NULL;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_username_format') THEN
    ALTER TABLE users ADD CONSTRAINT users_username_format
      CHECK (username IS NULL OR username ~ '^[A-Za-z0-9][A-Za-z0-9 _.-]{1,38}[A-Za-z0-9]$');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_avatar_size') THEN
    ALTER TABLE users ADD CONSTRAINT users_avatar_size CHECK (avatar_data IS NULL OR octet_length(avatar_data) <= 307200);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_login_method') THEN
    ALTER TABLE users ADD CONSTRAINT users_login_method CHECK (password_hash IS NOT NULL OR github_id IS NOT NULL);
  END IF;
END $$;

-- ---------------------------------------------------------------------
--  2. sessions  (only the SHA-256 hash of the session token is stored)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sessions (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_token_hash  CHAR(64)    NOT NULL,
  user_agent          VARCHAR(300),
  ip_address          VARCHAR(64),
  expires_at          TIMESTAMPTZ NOT NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_activity       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT sessions_token_hash_unique UNIQUE (session_token_hash),
  CONSTRAINT sessions_expiry_check CHECK (expires_at > created_at)
);
CREATE INDEX IF NOT EXISTS idx_sessions_user_id    ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

-- ---------------------------------------------------------------------
--  3. api_keys  (AYAKASYNC keys — plaintext is NEVER stored)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS api_keys (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name          VARCHAR(60) NOT NULL,
  key_prefix    VARCHAR(20) NOT NULL,
  key_hash      CHAR(64)    NOT NULL,
  status        VARCHAR(12) NOT NULL DEFAULT 'active',
  total_requests BIGINT     NOT NULL DEFAULT 0,
  last_used_at  TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at    TIMESTAMPTZ,
  revoked_at    TIMESTAMPTZ,
  CONSTRAINT api_keys_hash_unique UNIQUE (key_hash),
  CONSTRAINT api_keys_status_check CHECK (status IN ('active', 'inactive', 'revoked')),
  CONSTRAINT api_keys_name_length CHECK (char_length(name) BETWEEN 1 AND 60),
  CONSTRAINT api_keys_expiry_check CHECK (expires_at IS NULL OR expires_at > created_at)
);
CREATE INDEX IF NOT EXISTS idx_api_keys_user_id ON api_keys(user_id);
CREATE INDEX IF NOT EXISTS idx_api_keys_status  ON api_keys(status);

-- ---------------------------------------------------------------------
--  4. endpoints  (catalogue; status is synced by the app from provider config)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS endpoints (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name         VARCHAR(100) NOT NULL,
  slug         VARCHAR(80)  NOT NULL,
  category     VARCHAR(40)  NOT NULL,
  description  TEXT         NOT NULL DEFAULT '',
  method       VARCHAR(10)  NOT NULL DEFAULT 'GET',
  route        VARCHAR(200) NOT NULL,
  provider     VARCHAR(60)  NOT NULL,
  status       VARCHAR(30)  NOT NULL DEFAULT 'provider_not_configured',
  created_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  CONSTRAINT endpoints_slug_unique  UNIQUE (slug),
  CONSTRAINT endpoints_route_unique UNIQUE (method, route),
  CONSTRAINT endpoints_method_check CHECK (method IN ('GET', 'POST', 'PUT', 'PATCH', 'DELETE')),
  CONSTRAINT endpoints_status_check CHECK (status IN ('active', 'provider_not_configured', 'maintenance', 'disabled'))
);
CREATE INDEX IF NOT EXISTS idx_endpoints_category ON endpoints(category);

-- ---------------------------------------------------------------------
--  5. api_requests  (request logs — never contains keys, headers or secrets)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS api_requests (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id     VARCHAR(64)  NOT NULL,
  user_id        UUID         REFERENCES users(id)     ON DELETE CASCADE,
  api_key_id     UUID         REFERENCES api_keys(id)  ON DELETE SET NULL,
  endpoint_id    UUID         REFERENCES endpoints(id) ON DELETE SET NULL,
  endpoint_slug  VARCHAR(80),
  route          VARCHAR(200) NOT NULL,
  method         VARCHAR(10)  NOT NULL,
  source         VARCHAR(12)  NOT NULL DEFAULT 'api_key',
  status_code    SMALLINT     NOT NULL,
  success        BOOLEAN      NOT NULL,
  response_time  INTEGER      NOT NULL DEFAULT 0,
  error_code     VARCHAR(60),
  target_host    VARCHAR(255),
  created_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  CONSTRAINT api_requests_request_id_unique UNIQUE (request_id),
  CONSTRAINT api_requests_status_code_check CHECK (status_code BETWEEN 100 AND 599),
  CONSTRAINT api_requests_response_time_check CHECK (response_time >= 0),
  CONSTRAINT api_requests_source_check CHECK (source IN ('api_key', 'playground'))
);
CREATE INDEX IF NOT EXISTS idx_api_requests_user_created ON api_requests(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_api_requests_key_created  ON api_requests(api_key_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_api_requests_endpoint     ON api_requests(endpoint_id);
CREATE INDEX IF NOT EXISTS idx_api_requests_created      ON api_requests(created_at DESC);

-- ---------------------------------------------------------------------
--  6. api_usage_daily  (aggregated per user / endpoint / day)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS api_usage_daily (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id              UUID    NOT NULL REFERENCES users(id)     ON DELETE CASCADE,
  endpoint_id          UUID    NOT NULL REFERENCES endpoints(id) ON DELETE CASCADE,
  request_date         DATE    NOT NULL DEFAULT CURRENT_DATE,
  total_requests       INTEGER NOT NULL DEFAULT 0,
  successful_requests  INTEGER NOT NULL DEFAULT 0,
  failed_requests      INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT api_usage_daily_unique UNIQUE (user_id, endpoint_id, request_date),
  CONSTRAINT api_usage_daily_counts_check CHECK (
    total_requests >= 0 AND successful_requests >= 0 AND failed_requests >= 0
    AND successful_requests + failed_requests = total_requests
  )
);
CREATE INDEX IF NOT EXISTS idx_api_usage_daily_user_date ON api_usage_daily(user_id, request_date DESC);

-- ---------------------------------------------------------------------
--  7. password_resets  (only token hashes are stored, single use)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS password_resets (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  CHAR(64)    NOT NULL,
  expires_at  TIMESTAMPTZ NOT NULL,
  used_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT password_resets_token_unique UNIQUE (token_hash)
);
CREATE INDEX IF NOT EXISTS idx_password_resets_user ON password_resets(user_id);

-- ---------------------------------------------------------------------
--  8. endpoint_providers  (non-secret provider metadata — secrets stay in env vars)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS endpoint_providers (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  endpoint_id         UUID        NOT NULL REFERENCES endpoints(id) ON DELETE CASCADE,
  provider_name       VARCHAR(60) NOT NULL,
  configuration_json  JSONB       NOT NULL DEFAULT '{}'::jsonb,
  status              VARCHAR(30) NOT NULL DEFAULT 'not_configured',
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT endpoint_providers_unique UNIQUE (endpoint_id, provider_name),
  CONSTRAINT endpoint_providers_status_check CHECK (status IN ('configured', 'not_configured', 'error'))
);

-- ---------------------------------------------------------------------
--  9. user_settings
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS user_settings (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id               UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  theme                 VARCHAR(10) NOT NULL DEFAULT 'dark',
  timezone              VARCHAR(64) NOT NULL DEFAULT 'UTC',
  notification_enabled  BOOLEAN     NOT NULL DEFAULT TRUE,
  default_key_expiry_days INTEGER,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT user_settings_user_unique UNIQUE (user_id),
  CONSTRAINT user_settings_theme_check CHECK (theme IN ('system', 'dark', 'light')),
  CONSTRAINT user_settings_expiry_check CHECK (default_key_expiry_days IS NULL OR default_key_expiry_days BETWEEN 1 AND 3650)
);

-- Upgrade older databases: allow the "system" theme (follow the OS setting).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_settings_theme_check'
             AND pg_get_constraintdef(oid) NOT LIKE '%system%') THEN
    ALTER TABLE user_settings DROP CONSTRAINT user_settings_theme_check;
    ALTER TABLE user_settings ADD CONSTRAINT user_settings_theme_check CHECK (theme IN ('system', 'dark', 'light'));
  END IF;
END $$;

-- ---------------------------------------------------------------------
-- 10. system_settings
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS system_settings (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  setting_key    VARCHAR(80) NOT NULL,
  setting_value  TEXT        NOT NULL DEFAULT '',
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT system_settings_key_unique UNIQUE (setting_key)
);

-- ---------------------------------------------------------------------
-- 11. login_attempts  (durable brute-force protection across serverless instances)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS login_attempts (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email       VARCHAR(254) NOT NULL,
  ip_address  VARCHAR(64)  NOT NULL,
  success     BOOLEAN      NOT NULL DEFAULT FALSE,
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_login_attempts_email_created ON login_attempts(email, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_login_attempts_ip_created    ON login_attempts(ip_address, created_at DESC);

-- ---------------------------------------------------------------------
--  updated_at triggers
-- ---------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_users_updated_at ON users;
CREATE TRIGGER trg_users_updated_at BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION ayaka_set_updated_at();

DROP TRIGGER IF EXISTS trg_endpoints_updated_at ON endpoints;
CREATE TRIGGER trg_endpoints_updated_at BEFORE UPDATE ON endpoints
  FOR EACH ROW EXECUTE FUNCTION ayaka_set_updated_at();

DROP TRIGGER IF EXISTS trg_endpoint_providers_updated_at ON endpoint_providers;
CREATE TRIGGER trg_endpoint_providers_updated_at BEFORE UPDATE ON endpoint_providers
  FOR EACH ROW EXECUTE FUNCTION ayaka_set_updated_at();

DROP TRIGGER IF EXISTS trg_user_settings_updated_at ON user_settings;
CREATE TRIGGER trg_user_settings_updated_at BEFORE UPDATE ON user_settings
  FOR EACH ROW EXECUTE FUNCTION ayaka_set_updated_at();

DROP TRIGGER IF EXISTS trg_system_settings_updated_at ON system_settings;
CREATE TRIGGER trg_system_settings_updated_at BEFORE UPDATE ON system_settings
  FOR EACH ROW EXECUTE FUNCTION ayaka_set_updated_at();

-- ---------------------------------------------------------------------
--  Seed: endpoint catalogue
--  Status starts as 'provider_not_configured'. On boot the application
--  re-computes every status from the real provider configuration.
-- ---------------------------------------------------------------------
INSERT INTO endpoints (name, slug, category, description, method, route, provider) VALUES
  ('TikTok Downloader',               'tiktok-download',     'tiktok',     'Download a TikTok video (all available formats) from a video URL.',                 'GET', '/api/v1/tiktok/download',     'tiktok-external'),
  ('TikTok Video Without Watermark',  'tiktok-nowm',         'tiktok',     'Get the no-watermark video source of a TikTok post.',                               'GET', '/api/v1/tiktok/nowm',         'tiktok-external'),
  ('TikTok Music Downloader',         'tiktok-music',        'tiktok',     'Get the original sound/music used in a TikTok post.',                               'GET', '/api/v1/tiktok/music',        'tiktok-external'),
  ('TikTok MP3 Downloader',           'tiktok-mp3',          'tiktok',     'Extract the audio track of a TikTok video as MP3.',                                 'GET', '/api/v1/tiktok/mp3',          'tiktok-external'),
  ('TikTok Video Information',        'tiktok-info',         'tiktok',     'Official TikTok oEmbed data: title, author, thumbnail and embed HTML.',             'GET', '/api/v1/tiktok/info',         'tiktok-oembed'),
  ('TikTok User Information',         'tiktok-user',         'tiktok',     'Official TikTok creator oEmbed data for a profile URL.',                            'GET', '/api/v1/tiktok/user',         'tiktok-oembed'),
  ('Instagram Downloader',            'instagram-download',  'instagram',  'Download media (video, photo or carousel) from an Instagram post URL.',             'GET', '/api/v1/instagram/download',  'instagram-external'),
  ('Instagram Reels Downloader',      'instagram-reels',     'instagram',  'Download an Instagram Reel.',                                                       'GET', '/api/v1/instagram/reels',     'instagram-external'),
  ('Instagram Video Downloader',      'instagram-video',     'instagram',  'Download an Instagram video post.',                                                 'GET', '/api/v1/instagram/video',     'instagram-external'),
  ('Instagram Photo Downloader',      'instagram-photo',     'instagram',  'Download photos from an Instagram post or carousel.',                               'GET', '/api/v1/instagram/photo',     'instagram-external'),
  ('Instagram Story Downloader',      'instagram-story',     'instagram',  'Download a public Instagram story.',                                                'GET', '/api/v1/instagram/story',     'instagram-external'),
  ('Instagram Profile Information',   'instagram-profile',   'instagram',  'Public profile information for an Instagram account.',                              'GET', '/api/v1/instagram/profile',   'instagram-external'),
  ('YouTube Video Information',       'youtube-info',        'youtube',    'Official YouTube oEmbed data (title, channel, thumbnail, embed HTML).',             'GET', '/api/v1/youtube/info',        'youtube-oembed'),
  ('YouTube Video Metadata',          'youtube-metadata',    'youtube',    'Full metadata from the official YouTube Data API v3 (stats, duration, tags).',      'GET', '/api/v1/youtube/metadata',    'youtube-data-api'),
  ('YouTube Thumbnail',               'youtube-thumbnail',   'youtube',    'All thumbnail resolutions of a YouTube video (verified through oEmbed).',           'GET', '/api/v1/youtube/thumbnail',   'youtube-oembed'),
  ('YouTube Downloader',              'youtube-download',    'youtube',    'Download a YouTube video through a licensed download provider.',                    'GET', '/api/v1/youtube/download',    'youtube-external'),
  ('YouTube MP3',                     'youtube-mp3',         'youtube',    'Audio (MP3) of a YouTube video through a licensed provider.',                       'GET', '/api/v1/youtube/mp3',         'youtube-external'),
  ('YouTube MP4',                     'youtube-mp4',         'youtube',    'Video (MP4) of a YouTube video through a licensed provider.',                       'GET', '/api/v1/youtube/mp4',         'youtube-external'),
  ('Facebook Video Downloader',       'facebook-download',   'facebook',   'Download a public Facebook video.',                                                 'GET', '/api/v1/facebook/download',   'facebook-external'),
  ('Facebook Reels Downloader',       'facebook-reels',      'facebook',   'Download a public Facebook Reel.',                                                  'GET', '/api/v1/facebook/reels',      'facebook-external'),
  ('Facebook Video Information',      'facebook-info',       'facebook',   'Official Meta oEmbed data for a public Facebook video.',                            'GET', '/api/v1/facebook/info',       'meta-oembed'),
  ('Twitter Video Downloader',        'twitter-download',    'twitter',    'Download video/GIF media from a public X (Twitter) post.',                          'GET', '/api/v1/twitter/download',    'twitter-external'),
  ('Twitter Media Information',       'twitter-info',        'twitter',    'Official X (Twitter) oEmbed data for a public post.',                               'GET', '/api/v1/twitter/info',        'twitter-oembed'),
  ('Pinterest Image Downloader',      'pinterest-image',     'pinterest',  'Download the original image of a Pinterest pin.',                                   'GET', '/api/v1/pinterest/image',     'pinterest-external'),
  ('Pinterest Video Downloader',      'pinterest-video',     'pinterest',  'Download the video of a Pinterest pin.',                                            'GET', '/api/v1/pinterest/video',     'pinterest-external'),
  ('Threads Downloader',              'threads-download',    'threads',    'Download media from a public Threads post.',                                        'GET', '/api/v1/threads/download',    'threads-external'),
  ('SnackVideo Downloader',           'snackvideo-download', 'snackvideo', 'Download a SnackVideo video.',                                                      'GET', '/api/v1/snackvideo/download', 'snackvideo-external'),
  ('CapCut Template Downloader',      'capcut-template',     'capcut',     'Get the preview video and metadata of a CapCut template.',                          'GET', '/api/v1/capcut/template',     'capcut-external'),
  ('Spotify Metadata',                'spotify-metadata',    'spotify',    'Official Spotify oEmbed metadata for tracks, albums, playlists, shows, episodes.',  'GET', '/api/v1/spotify/metadata',    'spotify-oembed'),
  ('Media Information',               'media-info',          'media',      'Inspect a public media URL (content-type, size, filename) with SSRF protection.',   'GET', '/api/v1/media/info',          'media-inspector')
ON CONFLICT (slug) DO UPDATE SET
  name        = EXCLUDED.name,
  category    = EXCLUDED.category,
  description = EXCLUDED.description,
  method      = EXCLUDED.method,
  route       = EXCLUDED.route,
  provider    = EXCLUDED.provider;

-- ---------------------------------------------------------------------
--  Seed: system settings
-- ---------------------------------------------------------------------
INSERT INTO system_settings (setting_key, setting_value) VALUES
  ('service_name',        'AYAKA API'),
  ('api_key_system',      'AYAKASYNC'),
  ('api_version',         '1.0.0'),
  ('max_keys_per_user',   '10'),
  ('rate_limit_per_minute','60'),
  ('maintenance_mode',    'false'),
  ('maintenance_message', 'AYAKA API is undergoing scheduled maintenance. Please try again shortly.')
ON CONFLICT (setting_key) DO NOTHING;

-- ---------------------------------------------------------------------
--  Housekeeping helper (optional): call periodically to purge stale rows
--    SELECT ayaka_cleanup();
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ayaka_cleanup()
RETURNS VOID AS $$
BEGIN
  DELETE FROM sessions        WHERE expires_at < NOW();
  DELETE FROM password_resets WHERE expires_at < NOW() - INTERVAL '1 day';
  DELETE FROM login_attempts  WHERE created_at < NOW() - INTERVAL '7 days';
END;
$$ LANGUAGE plpgsql;
