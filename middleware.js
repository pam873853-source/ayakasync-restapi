// Vercel Routing Middleware: requires the Cloudflare Turnstile human check
// (see src/utils/humanGate.js) before any page of the website is served.
import { next } from '@vercel/functions';
import { gateRedirectFor } from './src/utils/humanGate.js';

export const config = {
  runtime: 'nodejs',
  matcher: ['/((?!api/|assets/|verify|favicon).*)']
};

export default function middleware(request) {
  const url = new URL(request.url);
  const target = gateRedirectFor(url.pathname, url.search, request.headers.get('cookie'));
  if (target) {
    return new Response(null, { status: 302, headers: { Location: target, 'Cache-Control': 'no-store' } });
  }
  return next();
}
