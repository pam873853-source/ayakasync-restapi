// Pinterest adapter: licensed external provider (PINTEREST_PROVIDER_URL).
import { createExternalProvider } from './external.js';

export const PINTEREST_DOMAINS = [
  'pinterest.com', 'pin.it', 'pinterest.co.uk', 'pinterest.ca', 'pinterest.de', 'pinterest.fr', 'pinterest.es',
  'pinterest.it', 'pinterest.jp', 'pinterest.com.au', 'pinterest.co.kr', 'pinterest.com.mx', 'pinterest.ph', 'pinterest.nz'
];
export const pinterestExternal = createExternalProvider('PINTEREST', 'pinterest');
