// Keeps the endpoints / endpoint_providers tables in sync with the code registry
// and the real provider configuration (status is never claimed "active" unless usable).
import { transaction } from './pool.js';
import { ENDPOINTS } from '../providers/registry.js';

let syncPromise = null;
let endpointIdBySlug = new Map();

export function ensureSynced() {
  if (!syncPromise) {
    syncPromise = doSync().catch((err) => {
      syncPromise = null; // retry on next request
      throw err;
    });
  }
  return syncPromise;
}

async function doSync() {
  await transaction(async (client) => {
    for (const ep of ENDPOINTS) {
      const status = ep.isConfigured() ? 'active' : 'provider_not_configured';
      const r = await client.query(
        `INSERT INTO endpoints (name, slug, category, description, method, route, provider, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (slug) DO UPDATE SET name=EXCLUDED.name, category=EXCLUDED.category, description=EXCLUDED.description,
           method=EXCLUDED.method, route=EXCLUDED.route, provider=EXCLUDED.provider,
           status = CASE WHEN endpoints.status IN ('maintenance','disabled') THEN endpoints.status ELSE EXCLUDED.status END
         RETURNING id, status`,
        [ep.name, ep.slug, ep.category, ep.description, ep.method, ep.route, ep.provider, status]
      );
      endpointIdBySlug.set(ep.slug, { id: r.rows[0].id, status: r.rows[0].status });
      await client.query(
        `INSERT INTO endpoint_providers (endpoint_id, provider_name, configuration_json, status)
         VALUES ($1,$2,$3,$4)
         ON CONFLICT (endpoint_id, provider_name) DO UPDATE SET configuration_json=EXCLUDED.configuration_json, status=EXCLUDED.status`,
        [r.rows[0].id, ep.provider, JSON.stringify(ep.publicProviderInfo()), ep.isConfigured() ? 'configured' : 'not_configured']
      );
    }
  });
  return endpointIdBySlug;
}

export function getEndpointRow(slug) {
  return endpointIdBySlug.get(slug) || null;
}
