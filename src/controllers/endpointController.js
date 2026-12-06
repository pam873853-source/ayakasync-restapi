import { ENDPOINTS, ENDPOINT_BY_SLUG, CATEGORIES, describeEndpoint } from '../providers/registry.js';
import { ensureSynced, getEndpointRow } from '../database/sync.js';
import { sendSuccess, ApiError } from '../utils/response.js';
import { getBaseUrl } from '../utils/baseUrl.js';

async function dbStatus(slug) {
  try { await ensureSynced(); return getEndpointRow(slug)?.status || null; } catch { return null; }
}

export async function list(req, res) {
  const base = getBaseUrl();
  const endpoints = await Promise.all(ENDPOINTS.map(async (e) => describeEndpoint(e, base, await dbStatus(e.slug))));
  const categories = Object.entries(CATEGORIES).map(([id, c]) => ({
    id, ...c, total: endpoints.filter((e) => e.category === id).length, active: endpoints.filter((e) => e.category === id && e.status === 'active').length
  }));
  sendSuccess(req, res, { base_url: base, total: endpoints.length, active: endpoints.filter((e) => e.status === 'active').length, categories, endpoints });
}

export async function detail(req, res) {
  const ep = ENDPOINT_BY_SLUG.get(String(req.params.slug));
  if (!ep) throw new ApiError(404, 'ENDPOINT_NOT_FOUND', 'Endpoint tidak ditemukan');
  sendSuccess(req, res, { endpoint: describeEndpoint(ep, getBaseUrl(), await dbStatus(ep.slug)), category: CATEGORIES[ep.category] });
}
