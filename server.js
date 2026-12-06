// Local development server. Production on Vercel uses api/index.js instead.
import app from './src/app.js';
import config from './src/utils/config.js';
import { getBaseUrl } from './src/utils/baseUrl.js';
import { checkDatabase } from './src/database/pool.js';

app.listen(config.port, async () => {
  console.log(`\n  AYAKA API running at ${getBaseUrl()}  (env: ${config.nodeEnv})`);
  const db = await checkDatabase();
  console.log(`  Database: ${db.status}${db.latency_ms != null ? ` (${db.latency_ms} ms)` : ''}${db.error ? ` — ${db.error}` : ''}\n`);
});
