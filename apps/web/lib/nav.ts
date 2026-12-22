/**
 * Returns a same-origin path that is safe to redirect to after login. Rejects absolute URLs,
 * protocol-relative URLs (`//evil.com`) and backslash tricks to prevent open redirects.
 */
export function safeNextPath(next: string | null | undefined, fallback = '/home'): string {
  if (!next) return fallback;
  // Browsers strip tabs and newlines from URLs, so reject control characters.
  // eslint-disable-next-line no-control-regex
  if (!next.startsWith('/') || next.startsWith('//') || next.includes('\\') || /[\u0000-\u001f]/.test(next))
    return fallback;
  if (next.startsWith('/signin') || next.startsWith('/register')) return fallback;
  return next;
}

export function loginUrl(next?: string | null): string {
  const safe = safeNextPath(next, '/home');
  const destination = safe === '/' ? '/home' : safe;
  return destination === '/home'
    ? '/signin'
    : `/signin?next=${encodeURIComponent(destination)}`;
}
