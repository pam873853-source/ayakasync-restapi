// Instagram adapter: Instagram has no public keyless media API, so every endpoint
// requires a licensed external provider (INSTAGRAM_PROVIDER_URL / INSTAGRAM_PROVIDER_KEY).
import { createExternalProvider } from './external.js';

export const INSTAGRAM_DOMAINS = ['instagram.com', 'instagr.am'];
export const instagramExternal = createExternalProvider('INSTAGRAM', 'instagram');
