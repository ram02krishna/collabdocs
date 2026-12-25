import type { Metadata } from 'next';
import { Check, History } from 'lucide-react';
import { BackLink } from '@/components/BackLink';
import { CHANGELOG } from '@/lib/content';

export const metadata: Metadata = { title: 'Changelog' };

export default function ChangelogPage() {
  const releases = [...CHANGELOG].reverse();

  return (
    <div className="mx-auto max-w-4xl">
      <BackLink href="/" label="Back to home" />
      <header className="max-w-2xl">
        <p className="inline-flex items-center gap-2 text-sm font-bold uppercase tracking-[0.16em] text-brand-ink">
          <History className="h-4 w-4" aria-hidden />
          Product updates
        </p>
        <h1 className="mt-4 text-4xl font-extrabold tracking-tight sm:text-5xl">Changelog</h1>
        <p className="mt-4 text-lg leading-relaxed text-muted">
          A running log of what’s new in CollabDocs.
        </p>
      </header>

      <div className="mt-10 space-y-5">
        {releases.map((release) => (
          <article
            key={release.date}
            className="rounded-3xl border border-line bg-surface p-6 shadow-card sm:p-8"
          >
            <h2 className="text-2xl font-bold tracking-tight">{release.date}</h2>
            <ul className="mt-6 space-y-4">
              {release.items.map((item) => (
                <li key={item} className="flex items-start gap-3 leading-relaxed text-muted">
                  <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand-ink">
                    <Check className="h-3.5 w-3.5" aria-hidden />
                  </span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </article>
        ))}
      </div>
    </div>
  );
}
