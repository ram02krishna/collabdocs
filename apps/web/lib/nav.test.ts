import { describe, expect, it } from 'vitest';
import { loginUrl, safeNextPath } from './nav';

describe('safeNextPath', () => {
  it('accepts same-origin paths', () => {
    expect(safeNextPath('/share/abc')).toBe('/share/abc');
    expect(safeNextPath('/d/1?x=2')).toBe('/d/1?x=2');
  });

  it.each([
    '//evil.com',
    'https://evil.com',
    '/\\evil.com',
    'javascript:alert(1)',
    '',
    null,
    undefined,
  ])('rejects unsafe value %s', (value) => {
    expect(safeNextPath(value as string | null | undefined)).toBe('/');
  });

  it('never loops back to auth pages', () => {
    expect(safeNextPath('/login?next=/x')).toBe('/');
    expect(safeNextPath('/register')).toBe('/');
  });

  it('builds login URLs that preserve the destination', () => {
    expect(loginUrl('/share/t')).toBe('/login?next=%2Fshare%2Ft');
    expect(loginUrl('/')).toBe('/login');
  });
});
