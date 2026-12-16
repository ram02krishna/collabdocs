import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { middleware } from '../../middleware';

describe('apps/web auth guard middleware', () => {
  it('redirects unauthenticated requests on / and /d/:id to /login', () => {
    const rootReq = new NextRequest('http://localhost:3000/');
    const rootRes = middleware(rootReq);
    expect(rootRes.status).toBe(307);
    expect(rootRes.headers.get('location')).toBe('http://localhost:3000/login');

    const docReq = new NextRequest('http://localhost:3000/d/123');
    const docRes = middleware(docReq);
    expect(docRes.status).toBe(307);
    expect(docRes.headers.get('location')).toBe('http://localhost:3000/login?next=%2Fd%2F123');
  });

  it('allows public /login and /register without cookies', () => {
    const loginRes = middleware(new NextRequest('http://localhost:3000/login'));
    expect(loginRes.status).toBe(200);

    const registerRes = middleware(new NextRequest('http://localhost:3000/register'));
    expect(registerRes.status).toBe(200);
  });

  it('allows protected routes when session cookie is present', () => {
    const req = new NextRequest('http://localhost:3000/', {
      headers: { cookie: 'access_token=jwt-value' },
    });
    const res = middleware(req);
    expect(res.status).toBe(200);
  });
});
