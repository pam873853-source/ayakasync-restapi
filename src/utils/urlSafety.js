// URL validation + SSRF protection used by every downloader endpoint.
import dns from 'node:dns/promises';
import net from 'node:net';
import { ApiError } from './response.js';

const MAX_URL_LENGTH = 2048;

// Returns true when an IP address is loopback, private, link-local, multicast, reserved, etc.
export function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return (
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||   // CGNAT
      (a === 169 && b === 254) ||             // link-local / cloud metadata
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19))
    );
  }
  if (net.isIPv6(ip)) {
    const v = ip.toLowerCase();
    if (v === '::' || v === '::1') return true;
    if (v.startsWith('::ffff:')) return isPrivateIp(v.slice(7));
    return /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(v) || v.startsWith('64:ff9b') || v.startsWith('2001:db8');
  }
  return true;
}

export function hostMatches(hostname, allowedDomains) {
  const h = hostname.toLowerCase().replace(/\.$/, '');
  return allowedDomains.some((d) => h === d || h.endsWith(`.${d}`));
}

// Syntactic validation of a user supplied URL. allowedDomains === null means "any public host".
export function validateTargetUrl(raw, allowedDomains) {
  if (!raw || typeof raw !== 'string') throw new ApiError(400, 'MISSING_PARAMETER', 'The url query parameter is required');
  const value = raw.trim();
  if (value.length > MAX_URL_LENGTH) throw new ApiError(400, 'INVALID_URL', 'The provided URL is too long');
  let url;
  try { url = new URL(value); } catch { throw new ApiError(400, 'INVALID_URL', 'The provided URL is invalid'); }
  if (!['http:', 'https:'].includes(url.protocol)) throw new ApiError(400, 'INVALID_URL', 'Only http and https URLs are allowed');
  if (url.username || url.password) throw new ApiError(400, 'INVALID_URL', 'URLs with credentials are not allowed');
  if (url.port && !['80', '443'].includes(url.port)) throw new ApiError(400, 'INVALID_URL', 'Custom ports are not allowed');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host)) throw new ApiError(400, 'INVALID_URL', 'IP address URLs are not allowed');
  if (/^(localhost|.*\.localhost|.*\.local|.*\.internal|.*\.lan|.*\.home)$/i.test(host) || !host.includes('.')) {
    throw new ApiError(400, 'BLOCKED_HOST', 'Internal hostnames are not allowed');
  }
  if (allowedDomains && !hostMatches(host, allowedDomains)) {
    throw new ApiError(400, 'INVALID_DOMAIN', `URL domain is not supported by this endpoint. Allowed: ${allowedDomains.join(', ')}`);
  }
  url.hash = '';
  return url;
}

// Resolves a hostname and rejects it when any resolved address is private.
export async function assertPublicHost(hostname) {
  let records;
  try {
    records = await dns.lookup(hostname, { all: true, verbatim: true });
  } catch {
    throw new ApiError(400, 'UNRESOLVABLE_HOST', 'The URL host could not be resolved');
  }
  if (!records.length || records.some((r) => isPrivateIp(r.address))) {
    throw new ApiError(400, 'BLOCKED_HOST', 'The URL resolves to a private or reserved address');
  }
  return records;
}
