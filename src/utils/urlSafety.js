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
  if (!raw || typeof raw !== 'string') throw new ApiError(400, 'MISSING_PARAMETER', 'Parameter query url wajib diisi');
  const value = raw.trim();
  if (value.length > MAX_URL_LENGTH) throw new ApiError(400, 'INVALID_URL', 'URL yang diberikan terlalu panjang');
  let url;
  try { url = new URL(value); } catch { throw new ApiError(400, 'INVALID_URL', 'URL yang diberikan tidak valid'); }
  if (!['http:', 'https:'].includes(url.protocol)) throw new ApiError(400, 'INVALID_URL', 'Hanya URL http dan https yang diizinkan');
  if (url.username || url.password) throw new ApiError(400, 'INVALID_URL', 'URL yang berisi kredensial tidak diizinkan');
  if (url.port && !['80', '443'].includes(url.port)) throw new ApiError(400, 'INVALID_URL', 'Port kustom tidak diizinkan');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host)) throw new ApiError(400, 'INVALID_URL', 'URL berupa alamat IP tidak diizinkan');
  if (/^(localhost|.*\.localhost|.*\.local|.*\.internal|.*\.lan|.*\.home)$/i.test(host) || !host.includes('.')) {
    throw new ApiError(400, 'BLOCKED_HOST', 'Hostname internal tidak diizinkan');
  }
  if (allowedDomains && !hostMatches(host, allowedDomains)) {
    throw new ApiError(400, 'INVALID_DOMAIN', `Domain URL tidak didukung oleh endpoint ini. Domain yang diizinkan: ${allowedDomains.join(', ')}`);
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
    throw new ApiError(400, 'UNRESOLVABLE_HOST', 'Host URL tidak dapat di-resolve');
  }
  if (!records.length || records.some((r) => isPrivateIp(r.address))) {
    throw new ApiError(400, 'BLOCKED_HOST', 'URL mengarah ke alamat privat atau yang dicadangkan');
  }
  return records;
}
