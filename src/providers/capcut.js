// CapCut adapter: licensed external provider (CAPCUT_PROVIDER_URL).
import { createExternalProvider } from './external.js';

export const CAPCUT_DOMAINS = ['capcut.com', 'capcut.net'];
export const capcutExternal = createExternalProvider('CAPCUT', 'capcut');
