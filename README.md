# AYAKA API

Platform **REST API Management** dan **Social Media Downloader API** dengan sistem API key **AYAKASYNC**.
Frontend: HTML5, CSS3, Vanilla JS (ES modules), Fetch API, Lucide Icons, Chart.js (self-hosted, tanpa CDN).
Backend: Node.js + Express (ES Modules), Neon PostgreSQL (`pg`), siap deploy ke Vercel (serverless).

---

## Fitur

- Landing page responsif dengan animasi scroll dua arah (IntersectionObserver, menghormati `prefers-reduced-motion`). Statistik di landing diambil dari `/api/stats` (data nyata dari database, bukan angka palsu).
- Auth lengkap: register, login, logout, logout semua perangkat, forgot/reset password, ganti password, manajemen sesi, hapus akun.
  - Password di-hash dengan bcrypt (cost 12), tidak pernah plaintext.
  - Sesi server-side di tabel `sessions`, token disimpan sebagai HMAC hash, dikirim via cookie HTTP-only + `SameSite=Lax` (`__Host-` prefix di production).
  - Proteksi brute-force (lockout per email & per IP, tabel `login_attempts`), rate limit login, validasi email, proteksi CSRF (cek Origin).
- Dashboard: Overview (polling 15 detik + "Last updated"), API Keys, Endpoints, API Usage (Chart.js), Request Logs (search, filter, pagination, detail), API Playground, Documentation, Database Status (cek koneksi nyata), Profile, Settings. Sidebar bisa di-collapse, bottom navigation di mobile.
- API key `ac_live_…` dibuat dengan `crypto.randomBytes`, hanya **SHA-256 hash** yang disimpan, plaintext ditampilkan sekali. Aktif/nonaktif, rename, revoke, delete (dengan konfirmasi), masa berlaku opsional.
- Playground: setiap endpoint punya form & kolom URL sendiri, validasi domain, request nyata, menampilkan JSON asli, HTTP status, response time, preview media, serta panel **API RESPONSE / GENERATED CURL / CODE EXAMPLES** (JavaScript, Node.js, PHP, Python) yang ter-update otomatis. API key tidak pernah dimasukkan ke URL dan tidak pernah ditulis ke log.
- Logging setiap request (user, key id, endpoint, method, status, response time, request id, error code) + agregasi harian `api_usage_daily` dalam satu transaksi.
- Keamanan: Helmet (CSP ketat), CORS whitelist, rate limit per API key (berbasis database, aman untuk serverless), query terparameter, **proteksi SSRF** (whitelist domain per platform, blokir localhost/IP privat/link-local, validasi DNS di level socket, redirect diperiksa satu per satu, batas ukuran & timeout, bukan open proxy).

---

## Struktur folder

```
ayaka-api/
├── public/                 # Frontend statis
│   ├── index.html  dashboard.html  login.html  register.html
│   ├── endpoints.html  documentation.html
│   ├── forgot-password.html  reset-password.html  404.html
│   └── assets/
│       ├── css/style.css
│       ├── js/app.js  auth.js  dashboard.js  endpoints.js
│       ├── icons/      # favicon & logo
│       └── vendor/     # lucide.min.js, chart.umd.min.js (self-hosted)
├── api/index.js            # Entry serverless Vercel
├── src/
│   ├── app.js
│   ├── routes/  controllers/  middleware/  services/
│   ├── providers/          # satu adapter per layanan
│   ├── database/           # pool & sinkronisasi status endpoint
│   └── utils/
├── database/schema.sql     # SATU-SATUNYA file SQL
├── scripts/                # apply-schema, copy-vendor, smoke-test
├── server.js  vercel.json  package.json  .env.example  .gitignore
```

---

## Menjalankan secara lokal

Prasyarat: Node.js 18.18+ dan database PostgreSQL (Neon atau PostgreSQL lokal).

```bash
npm install
cp .env.example .env        # lalu isi DATABASE_URL dan SESSION_SECRET
npm run db:schema           # menjalankan database/schema.sql ke DATABASE_URL
npm run dev                 # http://localhost:3000
```

Buat `SESSION_SECRET`:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

Untuk PostgreSQL lokal tanpa SSL, set `DATABASE_SSL=disable`.

Tes cepat seluruh alur (server harus sedang berjalan):

```bash
npm test                    # atau: BASE_URL=https://domain-anda.vercel.app npm test
```

---

## Setup database Neon

1. Buat project di [Neon](https://neon.tech), salin connection string (pilih **Pooled connection**, sertakan `?sslmode=require`).
2. Buka **SQL Editor** di Neon, tempel seluruh isi `database/schema.sql`, lalu **Run**.
   Atau jalankan `npm run db:schema` dari komputer Anda.
3. Schema bersifat idempotent (aman dijalankan ulang). Isinya: 10 tabel wajib (`users`, `sessions`, `api_keys`, `endpoints`, `api_requests`, `api_usage_daily`, `password_resets`, `endpoint_providers`, `user_settings`, `system_settings`) + `login_attempts`, foreign key, index, constraint, `ON DELETE CASCADE`, trigger `updated_at`, seed katalog endpoint, dan fungsi `ayaka_cleanup()` untuk membersihkan sesi/token kedaluwarsa.

---

## Deploy ke Vercel

1. Push project ke GitHub (`.env` dan `node_modules` sudah di-ignore).
2. Import repository di Vercel. Framework preset: **Other**. Build command & output sudah diatur oleh `vercel.json` (`public/` sebagai static, `/api/*` diarahkan ke `api/index.js`).
3. Isi Environment Variables di **Project Settings → Environment Variables**:

| Variabel | Wajib | Keterangan |
|---|---|---|
| `DATABASE_URL` | Ya | Connection string Neon |
| `SESSION_SECRET` | Ya | Secret acak ≥ 32 karakter |
| `APP_URL` | Disarankan | Domain publik, mis. `https://ayaka-api.vercel.app`. Jika kosong, dipakai `VERCEL_URL` |
| `JWT_SECRET` | Opsional | Dicadangkan (sesi memakai tabel `sessions`, tidak butuh JWT) |
| `ENCRYPTION_SECRET` | Opsional | Dicadangkan untuk enkripsi konfigurasi provider |
| `YOUTUBE_PROVIDER_KEY` | Opsional | YouTube Data API v3 → mengaktifkan `/youtube/metadata` |
| `TIKTOK_PROVIDER_URL` + `TIKTOK_PROVIDER_KEY` | Opsional | Provider download TikTok berlisensi |
| `INSTAGRAM_PROVIDER_URL` + `INSTAGRAM_PROVIDER_KEY` | Opsional | Provider download Instagram |
| `META_OEMBED_ACCESS_TOKEN` | Opsional | Token Meta `APP_ID\|CLIENT_TOKEN` → `/facebook/info` |
| `SMTP_*` | Disarankan | Pengiriman email reset password |
| `ADMIN_USERNAME` + `ADMIN_PASSWORD` | Disarankan | Akun admin dibuat/diperbarui otomatis saat server start (mis. `OLPI STORE`). Password disimpan sebagai hash bcrypt, tidak pernah plaintext |
| `ADMIN_EMAIL` | Opsional | Email akun admin (default `<username>@admin.ayaka-api.local`) |
| `GITHUB_CLIENT_ID` + `GITHUB_CLIENT_SECRET` | Opsional | Mengaktifkan "Continue with GitHub" |
| `GITHUB_CALLBACK_URL` | Opsional | Default `<APP_URL>/api/auth/github/callback` |
| `TURNSTILE_SITE_KEY` + `TURNSTILE_SECRET_KEY` | Disarankan | Cloudflare Turnstile (anti-bot) di login, register, lupa password |

4. Deploy, lalu cek `https://domain-anda/api/v1/health`.

Base URL ditentukan otomatis: `APP_URL` → `VERCEL_URL` → `http://localhost:PORT`. Tidak ada domain yang di-hardcode.

---

## Admin, maintenance & login GitHub

### Akun admin
Isi `ADMIN_USERNAME` dan `ADMIN_PASSWORD` di Vercel. Saat request pertama, server membuat (atau memperbarui) akun admin tersebut di database — password di-hash bcrypt. Login di `/login.html` memakai **username atau email**. Menu **Admin Panel** di sidebar hanya muncul untuk role `admin`, dan setiap endpoint `/api/admin/*` diverifikasi di server (`403 ADMIN_ONLY` untuk user biasa).

### Mode maintenance
Di Admin Panel tekan **Enable maintenance**. Selama aktif:
- Semua request `/api/v1/*` dari user non-admin → `503 MAINTENANCE_MODE` (kecuali `/api/v1/health`).
- Dashboard user non-admin menampilkan layar maintenance; login & registrasi user biasa ditolak.
- Admin tetap punya akses penuh. Status disimpan di tabel `system_settings`, jadi berlaku di semua instance serverless.

### Login dengan GitHub
1. Buka GitHub → **Settings → Developer settings → OAuth Apps → New OAuth App**.
2. Homepage URL: `https://domain-anda.vercel.app`, Authorization callback URL: `https://domain-anda.vercel.app/api/auth/github/callback`.
3. Salin Client ID & buat Client Secret → isi `GITHUB_CLIENT_ID` dan `GITHUB_CLIENT_SECRET` di Vercel, lalu redeploy.
4. Akun yang sudah ada bisa menghubungkan GitHub dari **Settings → Connected accounts**. Akun GitHub baru otomatis dibuat. Email yang sudah terdaftar tidak di-link otomatis (harus login lalu hubungkan manual) untuk mencegah pengambilalihan akun.

Tanpa variabel tersebut tombol GitHub tampil nonaktif dengan keterangan "not configured" — tidak ada login palsu.

### Proteksi bot (Cloudflare Turnstile)
1. Buka [Cloudflare Dashboard → Turnstile](https://dash.cloudflare.com/?to=/:account/turnstile) → **Add widget**.
2. Isi nama, tambahkan domain (mis. `ayaka-api.vercel.app`, dan `localhost` untuk uji lokal), mode **Managed**.
3. Salin **Site Key** → `TURNSTILE_SITE_KEY` dan **Secret Key** → `TURNSTILE_SECRET_KEY` di Vercel, lalu redeploy.

Setelah aktif, form login, register, dan lupa password menampilkan widget Cloudflare. Server memverifikasi setiap token ke `challenges.cloudflare.com/turnstile/v0/siteverify` (token sekali pakai, dicek juga `action`-nya). Tanpa token → `400 CAPTCHA_REQUIRED`, token tidak valid → `403 CAPTCHA_FAILED`. Site key bersifat publik; secret key hanya ada di server dan tidak pernah dikirim ke browser. Jika kedua variabel kosong, proteksi nonaktif (widget tidak tampil).

Untuk uji coba bisa memakai test key resmi Cloudflare: site `1x00000000000000000000AA`, secret `1x0000000000000000000000000000000AA` (selalu lolos).

### Verifikasi sebelum masuk website
Jika Turnstile aktif, setiap pengunjung yang membuka halaman website (landing page, dashboard, docs, dll.) pertama kali diarahkan ke `/verify`. Setelah widget Cloudflare lolos, server memverifikasi token (`POST /api/gate/verify`, action `gate`) lalu memasang cookie `ayaka_hv` (HTTP-only, ditandatangani HMAC dengan `SESSION_SECRET`, berlaku 12 jam), dan pengunjung dikembalikan ke halaman tujuan. Di Vercel pengecekan dilakukan oleh `middleware.js` (Routing Middleware, `@vercel/functions`); secara lokal oleh middleware Express. Endpoint `/api/*` tidak terkena gate agar integrasi dengan API key tetap berjalan.

### Bahasa
Seluruh antarmuka website dan pesan error API memakai Bahasa Indonesia. Kode error (`INVALID_API_KEY`, `PROVIDER_NOT_CONFIGURED`, dll.) tetap dalam format konstanta agar mudah dipakai di kode klien.

### Tema: Sistem, Gelap, Terang
Pemilih tema 3 mode ada di topbar dashboard, navbar publik, halaman login/register, dan menu sheet di mobile. **Sistem** mengikuti pengaturan perangkat (dan berubah otomatis saat OS berganti mode). Pilihan disimpan di browser dan, untuk user yang login, di tabel `user_settings` sehingga ikut di perangkat lain.

### Profil permanen
Nama, username, bio, dan foto profil disimpan di PostgreSQL (foto ≤ 300 KB, divalidasi magic-byte, disajikan dari `/api/avatars/:id`). Refresh atau login dari perangkat lain tetap menampilkan profil yang sama.

### Statistik
Menu **Statistics** menghitung langsung dari tabel `api_requests`: total, success rate, median/p95 latency, grafik 24 jam, per platform, status code, dan hari. Tidak ada angka buatan.

### API key di Playground & cURL
API key tetap hanya ditampilkan sekali dan server hanya menyimpan hash SHA-256. Agar bisa dipakai lagi di Playground, key bisa diingat **di browser Anda sendiri** (localStorage). Contoh cURL yang dihasilkan memakai base URL endpoint, URL TikTok yang diisi, dan key Anda di header:

```bash
curl -X GET "https://domain-anda.vercel.app/api/v1/tiktok/mp3?url=https%3A%2F%2Fvt.tiktok.com%2FZSsvQRF7d%2F" \
  -H "Authorization: Bearer ac_live_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
```

Key sengaja diletakkan di header, bukan di URL, supaya tidak tercatat di log server/proxy.

### Update database
Setelah update ini, jalankan ulang `database/schema.sql` di Neon SQL Editor (aman, idempotent) untuk menambah kolom `username`, `bio`, `avatar_data`, `github_id`, dll.

---

## Format response

Sukses:

```json
{ "success": true, "service": "AYAKA API", "data": { }, "meta": { "request_id": "req_…", "response_time": 312 } }
```

Error:

```json
{ "success": false, "service": "AYAKA API", "error": { "code": "PROVIDER_NOT_CONFIGURED", "message": "…" }, "meta": { "request_id": "req_…" } }
```

Status HTTP: 200, 400, 401, 403, 404, 429, 500, 502, 503.

Autentikasi API:

```bash
curl -H "Authorization: Bearer ac_live_xxx" "$BASE/api/v1/youtube/info?url=https://www.youtube.com/watch?v=dQw4w9WgXcQ"
# atau
curl -H "X-API-Key: ac_live_xxx" "$BASE/api/v1/youtube/info?url=..."
```

API key di query string (`?apikey=`) sengaja ditolak agar tidak bocor ke log server/proxy.

---

## Status endpoint (jujur)

Status setiap endpoint dihitung otomatis dari konfigurasi server dan disinkronkan ke tabel `endpoints`. Endpoint tanpa provider mengembalikan **`503 PROVIDER_NOT_CONFIGURED`**, bukan data palsu.

| Endpoint | Sumber data | Tanpa konfigurasi |
|---|---|---|
| `/tiktok/info`, `/tiktok/user` | TikTok oEmbed resmi | Aktif |
| `/youtube/info` | YouTube oEmbed resmi | Aktif |
| `/youtube/thumbnail` | i.ytimg.com (dicek HEAD) | Aktif |
| `/twitter/info` | publish.twitter.com oEmbed | Aktif |
| `/spotify/metadata` | Spotify oEmbed | Aktif |
| `/media/info` | HEAD/GET aman ke URL media publik | Aktif |
| `/youtube/metadata` | YouTube Data API v3 | Butuh `YOUTUBE_PROVIDER_KEY` |
| `/facebook/info` | Meta oEmbed Read | Butuh `META_OEMBED_ACCESS_TOKEN` |
| `/tiktok/download`, `/nowm`, `/music`, `/mp3` | Provider eksternal | Butuh `TIKTOK_PROVIDER_URL` |
| `/instagram/download`, `/reels`, `/video`, `/photo`, `/story`, `/profile` | Provider eksternal | Butuh `INSTAGRAM_PROVIDER_URL` |
| `/youtube/download`, `/mp3`, `/mp4` | Provider eksternal | Butuh `YOUTUBE_DOWNLOAD_PROVIDER_URL` |
| `/facebook/download`, `/reels` | Provider eksternal | Butuh `FACEBOOK_PROVIDER_URL` |
| `/twitter/download` | Provider eksternal | Butuh `TWITTER_PROVIDER_URL` |
| `/pinterest/image`, `/video` | Provider eksternal | Butuh `PINTEREST_PROVIDER_URL` |
| `/threads/download`, `/snackvideo/download`, `/capcut/template` | Provider eksternal | Butuh `<PLATFORM>_PROVIDER_URL` |

### Menghubungkan provider download

Setiap platform punya adapter sendiri (`src/providers/*.js`). Endpoint download memakai adapter generik yang dikonfigurasi lewat env:

```
TIKTOK_PROVIDER_URL=https://provider-anda.com/v1/tiktok?url={url}&type={action}
TIKTOK_PROVIDER_KEY=secret-dari-provider
TIKTOK_PROVIDER_AUTH_HEADER=Authorization   # atau X-RapidAPI-Key
TIKTOK_PROVIDER_AUTH_SCHEME=Bearer          # "none" untuk key mentah
TIKTOK_PROVIDER_HOST=                       # opsional, untuk RapidAPI
```

`{url}` diganti URL target (ter-encode), `{action}` diganti aksi endpoint (`download`, `nowm`, `music`, `mp3`, `reels`, dll). URL provider wajib `https`. Respons provider diteruskan di `data.result`, dan link media diekstrak otomatis ke `data.media[]`. Key provider tidak pernah dikirim ke frontend.

Gunakan hanya provider yang berlisensi dan patuhi Terms of Service setiap platform serta hak cipta pemilik konten.

---

## Catatan

- Verifikasi email belum diimplementasikan; kolom `email_verified` tersedia dan ditampilkan apa adanya.
- Tanpa SMTP, link reset password hanya dicetak di console dan dikembalikan sebagai `dev_reset_url` saat **bukan** production. Di production, tanpa SMTP, email tidak terkirim (response tetap generik untuk mencegah enumerasi email).
- Rate limit API: `API_RATE_LIMIT_PER_MINUTE` per key (default 60). Maksimum key per user: `MAX_KEYS_PER_USER` (default 10).
- Jalankan `SELECT ayaka_cleanup();` secara berkala (mis. Neon scheduled query) untuk membersihkan sesi & token kedaluwarsa.
