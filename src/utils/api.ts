const configuredApiBase = (
  typeof import.meta.env.VITE_API_BASE_URL === 'string'
    ? import.meta.env.VITE_API_BASE_URL
    : ''
).trim();

const appBaseUrl = import.meta.env.BASE_URL || '/';

/**
 * Resolves an API path relative to the app's configured subdirectory base
 * (e.g. "/lingo/api/library/videos") or an explicit VITE_API_BASE_URL override.
 */
export function apiUrl(path: string): string {
  const base = configuredApiBase || appBaseUrl;
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  const normalizedPath = path.replace(/^\/+/, '');
  return `${normalizedBase}${normalizedPath}`;
}
