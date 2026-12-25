import { SITE } from '@/lib/site';
import Link from 'next/link';
import { BackLink } from '@/components/BackLink';

export function LegalPage({
  title,
  sections,
}: {
  title: string;
  sections: Array<[string, string]>;
}) {
  return (
    <div className="mx-auto max-w-5xl">
      <BackLink href="/" label="Back to home" />
      <header className="rounded-3xl border border-line bg-surface p-6 shadow-card sm:p-9">
        <p className="text-sm font-bold uppercase tracking-[0.16em] text-brand-ink">
          CollabDocs · Legal
        </p>
        <h1 className="mt-3 text-4xl font-extrabold tracking-tight sm:text-5xl">{title}</h1>
        <p className="mt-4 text-sm text-muted">Last updated {SITE.legalUpdated}</p>
      </header>

      <div className="mt-8 grid gap-10 lg:grid-cols-[220px_minmax(0,1fr)]">
        <aside className="hidden lg:block">
          <nav aria-label="On this page" className="sticky top-28">
            <p className="mb-3 text-xs font-bold uppercase tracking-[0.14em] text-muted">
              On this page
            </p>
            <ol className="grid gap-1 border-l border-line pl-3">
              {sections.map(([heading], index) => (
                <li key={heading}>
                  <a
                    href={`#section-${index + 1}`}
                    className="block rounded-r-lg px-2 py-1.5 text-sm text-muted transition hover:bg-hover hover:text-fg"
                  >
                    {heading}
                  </a>
                </li>
              ))}
            </ol>
          </nav>
        </aside>

        <article className="min-w-0 rounded-3xl border border-line bg-surface px-6 py-2 shadow-card sm:px-9">
          {sections.map(([heading, text], index) => (
            <section
              key={heading}
              id={`section-${index + 1}`}
              className="scroll-mt-28 border-b border-line py-6 last:border-b-0"
            >
              <h2 className="text-xl font-bold tracking-tight">{heading}</h2>
              <p className="mt-3 leading-relaxed text-muted">{text}</p>
            </section>
          ))}
          <section className="my-5 rounded-2xl bg-subtle p-5 sm:p-6">
            <h2 className="font-bold">Questions about this document?</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              Visit our contact page or email us at{' '}
              <a
                className="font-medium text-brand-ink underline underline-offset-4"
                href={`mailto:${SITE.contactEmail}`}
              >
                {SITE.contactEmail}
              </a>
              .
            </p>
            <Link
              href="/contact"
              className="mt-4 inline-flex items-center rounded-lg font-semibold text-brand-ink hover:underline"
            >
              Contact CollabDocs
            </Link>
          </section>
        </article>
      </div>
    </div>
  );
}
