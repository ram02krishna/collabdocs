import { describe, expect, it } from 'vitest';
import { isAllowedLinkUri } from './sanitize';

describe('isAllowedLinkUri', () => {
  it.each(['https://example.com', 'http://example.com/a?b=1', 'mailto:a@b.co', '/relative/path'])(
    'allows %s',
    (url) => expect(isAllowedLinkUri(url)).toBe(true),
  );

  it.each([
    'javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    ' javascript:alert(1)',
    'data:text/html,hi',
    '//evil.com',
    'vbscript:x',
  ])('blocks %s', (url) => expect(isAllowedLinkUri(url)).toBe(false));
});
