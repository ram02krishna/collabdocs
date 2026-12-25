import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { BackLink } from '@/components/BackLink';
import { POSTS } from '@/lib/content';
import { formatDate } from '@/lib/dates';

type Props = { params: Promise<{ slug: string }> };

const find = (slug: string) => POSTS.find((post) => post.slug === slug);

export const generateStaticParams = () => POSTS.map(({ slug }) => ({ slug }));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const post = find((await params).slug);
  return post ? { title: post.title, description: post.summary } : {};
}

export default async function PostPage({ params }: Props) {
  const post = find((await params).slug);
  if (!post) notFound();
  return (
    <div className="mx-auto max-w-3xl">
      <BackLink href="/blog" label="Back to blog" />
      <article className="rounded-3xl border border-line bg-surface px-6 py-8 shadow-card sm:px-10 sm:py-12">
        <header className="border-b border-line pb-7">
          <p className="text-sm font-bold uppercase tracking-[0.16em] text-brand-ink">
            The CollabDocs blog
          </p>
          <h1 className="mt-4 text-4xl font-extrabold tracking-tight sm:text-5xl">{post.title}</h1>
          <time dateTime={post.date} className="mt-4 block text-sm text-muted">
            {formatDate(post.date)}
          </time>
          <p className="mt-5 text-lg leading-relaxed text-muted">{post.summary}</p>
        </header>
        <div className="mt-7 space-y-5 text-lg leading-relaxed">
          {post.body.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </div>
      </article>
    </div>
  );
}
