import { NextResponse, type NextRequest } from 'next/server';

const PUBLIC_PATHS = ['/', '/signin', '/register', '/forgot-password'];

export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

export function middleware(_request: NextRequest) {
  // When the API is hosted on a separate domain (e.g. Render + Vercel), session cookies
  // belong to the API origin and are not visible to Next.js middleware on the web origin.
  // Route protection and 401 redirects are enforced client-side by AuthProvider via /api/auth/me.
  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
