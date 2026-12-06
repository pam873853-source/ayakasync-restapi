// Threads adapter: licensed external provider (THREADS_PROVIDER_URL).
import { createExternalProvider } from './external.js';

export const THREADS_DOMAINS = ['threads.net', 'threads.com'];
export const threadsExternal = createExternalProvider('THREADS', 'threads');
