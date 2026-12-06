// SnackVideo adapter: licensed external provider (SNACKVIDEO_PROVIDER_URL).
import { createExternalProvider } from './external.js';

export const SNACKVIDEO_DOMAINS = ['snackvideo.com', 'sck.io'];
export const snackvideoExternal = createExternalProvider('SNACKVIDEO', 'snackvideo');
