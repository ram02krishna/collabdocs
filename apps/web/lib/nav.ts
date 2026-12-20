/**
 * Returns a same-origin path that is safe to redirect to after login. Rejects absolute URLs,
 * protocol-relative URLs (`//evil.com`) and backslash tricks to prevent open redirects.
 */
export function safeNextPath(next: string | null | undefined, fallback = '/'): string {
  if (!next) return fallback;
  if (!next.startsWith('/') || next.startsWith('//') || next.includes('\\')) return fallback;
  if (next.startsWith('/login') || next.startsWith('/register')) return fallback;
  return next;
}

export function loginUrl(next?: string | null): string {
  const safe = safeNextPath(next, '/');
  return safe === '/' ? '/login' : `/login?next=${encodeURIComponent(safe)}`;
}
