import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { BackLink } from '@/components/BackLink';
import { USE_CASES, type UseCaseSlug } from '@/lib/content';

type Props = { params: Promise<{ slug: string }> };

const find = (slug: string) =>
  Object.hasOwn(USE_CASES, slug) ? USE_CASES[slug as UseCaseSlug] : undefined;

export const generateStaticParams = () => Object.keys(USE_CASES).map((slug) => ({ slug }));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const item = find((await params).slug);
  return item ? { title: `For ${item.name.toLowerCase()}`, description: item.intro } : {};
}

export default async function UseCasePage({ params }: Props) {
  const item = find((await params).slug);
  if (!item) notFound();
  return (
    <article className="max-w-3xl">
      <BackLink href="/" label="Back to home" />
      <h1 className="text-5xl font-extrabold leading-tight">{item.headline}</h1>
      <p className="mt-4 text-lg text-muted">{item.intro}</p>
      <dl className="mt-10 divide-y divide-line border-y border-line">
        {item.points.map(([title, text]) => (
          <div key={title} className="py-5">
            <dt className="text-lg font-bold">{title}</dt>
            <dd className="mt-1 text-muted">{text}</dd>
          </div>
        ))}
      </dl>
      <Link
        href="/register"
        className="mt-8 inline-flex h-12 items-center rounded-xl bg-brand px-7 font-semibold text-brand-fg"
      >
        Start free
      </Link>
    </article>
  );
}
