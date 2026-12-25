// Edit these before launch.
export const SITE = {
  name: 'CollabDocs',
  url: process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000',
  contactEmail: 'hello@example.com',
  /** Set to true once the AI key is on a paid tier; it changes the privacy policy. */
  aiPaidTier: false,
  legalUpdated: '25 December 2026',
};

export const PUBLIC_ROUTES = [
  '/',
  '/signin',
  '/register',
  '/forgot-password',
  '/use-cases',
  '/blog',
  '/changelog',
  '/contact',
  '/privacy',
  '/terms',
];
