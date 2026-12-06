// Applies database/schema.sql to DATABASE_URL (same as pasting it into the Neon SQL Editor).
import { readFileSync } from 'node:fs';
import { getPool } from '../src/database/pool.js';

const sql = readFileSync(new URL('../database/schema.sql', import.meta.url), 'utf8');
try {
  await getPool().query(sql);
  console.log('Schema applied successfully.');
} catch (err) {
  console.error('Failed to apply schema:', err.message);
  process.exitCode = 1;
} finally {
  await getPool().end();
}
