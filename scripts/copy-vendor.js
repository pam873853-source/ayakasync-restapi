// Copies front-end vendor libraries (Lucide + Chart.js) into public/assets/vendor
// so the site never depends on a third-party CDN at runtime.
import { copyFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const out = resolve('public/assets/vendor');
mkdirSync(out, { recursive: true });
copyFileSync(resolve('node_modules/lucide/dist/umd/lucide.min.js'), resolve(out, 'lucide.min.js'));
copyFileSync(resolve('node_modules/chart.js/dist/chart.umd.min.js'), resolve(out, 'chart.umd.min.js'));
console.log('Vendor files copied to public/assets/vendor');
