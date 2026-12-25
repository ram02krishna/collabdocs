import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, BookOpen } from 'lucide-react';
import { BackLink } from '@/components/BackLink';
import { POSTS } from '@/lib/content';
import { formatDate } from '@/lib/dates';

export const metadata: Metadata = { title: 'Blog' };

export default function BlogPage() {
  const posts = [...POSTS].sort((first, second) => second.date.localeCompare(first.date));

  return (
    <div className="mx-auto max-w-4xl">
      <BackLink href="/" label="Back to home" />
      <header className="max-w-2xl">
        <p className="inline-flex items-center gap-2 text-sm font-bold uppercase tracking-[0.16em] text-brand-ink">
          <BookOpen className="h-4 w-4" aria-hidden />
          The CollabDocs blog
        </p>
        <h1 className="mt-4 text-4xl font-extrabold tracking-tight sm:text-5xl">
          Ideas for better teamwork
        </h1>
        <p className="mt-4 text-lg leading-relaxed text-muted">
          Product news and practical notes on writing, planning and creating together.
        </p>
      </header>

      <div className="mt-10 space-y-4">
        {posts.map((post, index) => (
          <article
            key={post.slug}
            className="rounded-3xl border border-line bg-surface p-6 shadow-card transition hover:border-brand-line hover:shadow-lift sm:p-8"
          >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
              {index === 0 ? (
                <span className="rounded-full bg-brand-soft px-3 py-1 font-semibold text-brand-ink">
                  Latest article
                </span>
              ) : null}
              <time dateTime={post.date} className="text-muted">
                {formatDate(post.date)}
              </time>
            </div>
            <h2 className="mt-4 text-2xl font-bold tracking-tight sm:text-3xl">
              <Link href={`/blog/${post.slug}`} className="rounded-sm hover:text-brand-ink">
                {post.title}
              </Link>
            </h2>
            <p className="mt-3 max-w-2xl leading-relaxed text-muted">{post.summary}</p>
            <Link
              href={`/blog/${post.slug}`}
              className="mt-6 inline-flex items-center gap-2 rounded-lg font-semibold text-brand-ink hover:underline"
            >
              Read article <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
          </article>
        ))}
      </div>
    </div>
  );
}
