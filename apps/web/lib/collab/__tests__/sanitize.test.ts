import { describe, expect, it } from 'vitest';
import { isAllowedLinkUri } from '../sanitize';

describe('link protocol sanitization', () => {
  it('allows http, https, mailto, and relative paths', () => {
    expect(isAllowedLinkUri('https://example.com/docs')).toBe(true);
    expect(isAllowedLinkUri('http://localhost:3000/d/123')).toBe(true);
    expect(isAllowedLinkUri('mailto:alice@collabdocs.dev')).toBe(true);
    expect(isAllowedLinkUri('/d/123')).toBe(true);
    expect(isAllowedLinkUri('#section-1')).toBe(true);
  });

  it('rejects javascript, data, vbscript, protocol-relative, and obfuscated schemes', () => {
    expect(isAllowedLinkUri('javascript:alert(1)')).toBe(false);
    expect(isAllowedLinkUri('  JaVaScRiPt:alert(1)  ')).toBe(false);
    expect(isAllowedLinkUri('java\tscript:alert(1)')).toBe(false);
    expect(isAllowedLinkUri('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isAllowedLinkUri('vbscript:msgbox(1)')).toBe(false);
    expect(isAllowedLinkUri('//evil.example.com')).toBe(false);
    expect(isAllowedLinkUri('')).toBe(false);
  });
});
