export const ALLOWED_LINK_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);

/**
 * Validates pasted or typed link URIs against an explicit protocol allow-list
 * (http, https, mailto). Blocks javascript:, data:, vbscript:, and unknown schemes.
 */
export function isAllowedLinkUri(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;

  // Reject control characters and whitespace tricks (e.g. "java\tscript:")
  // eslint-disable-next-line no-control-regex
  const cleaned = trimmed.replace(/[\u0000-\u001f\u007f\s]+/g, '');
  if (!cleaned) return false;

  if (cleaned.startsWith('/') || cleaned.startsWith('#')) {
    return !cleaned.startsWith('//');
  }

  try {
    const parsed = new URL(cleaned);
    return ALLOWED_LINK_PROTOCOLS.has(parsed.protocol.toLowerCase());
  } catch {
    return false;
  }
}
