import type { MetadataRoute } from 'next';
import { POSTS, USE_CASES } from '@/lib/content';
import { SITE } from '@/lib/site';

export default function sitemap(): MetadataRoute.Sitemap {
  const paths = [
    '/',
    '/blog',
    '/changelog',
    '/contact',
    '/privacy',
    '/terms',
    ...Object.keys(USE_CASES).map((slug) => `/use-cases/${slug}`),
    ...POSTS.map((post) => `/blog/${post.slug}`),
  ];
  return paths.map((path) => ({ url: `${SITE.url}${path}` }));
}
