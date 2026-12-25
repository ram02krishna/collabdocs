import type { Metadata } from 'next';
import { Mail } from 'lucide-react';
import { BackLink } from '@/components/BackLink';
import { SITE } from '@/lib/site';

export const metadata: Metadata = {
  title: 'Contact',
  description: 'Get in touch with the CollabDocs team.',
};

export default function ContactPage() {
  return (
    <div className="mx-auto max-w-3xl">
      <BackLink href="/" label="Back to home" />

      <section className="rounded-3xl border border-line bg-surface p-6 shadow-card sm:p-10">
        <p className="text-sm font-bold uppercase tracking-[0.16em] text-brand-ink">Contact</p>
        <h1 className="mt-3 text-4xl font-extrabold tracking-tight sm:text-5xl">
          Let’s hear from you.
        </h1>
        <p className="mt-4 max-w-2xl text-lg leading-relaxed text-muted">
          Questions about CollabDocs, feedback, or a privacy request? Send us an email and we’ll
          get your message to the right place.
        </p>

        <div className="mt-8 flex flex-col gap-5 rounded-2xl border border-line bg-bg p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div className="flex items-start gap-4">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand-ink">
              <Mail className="h-5 w-5" aria-hidden />
            </span>
            <div>
              <h2 className="font-bold">Email us</h2>
              <p className="mt-1 text-sm text-muted">{SITE.contactEmail}</p>
            </div>
          </div>
          <a
            href={`mailto:${SITE.contactEmail}`}
            className="inline-flex h-11 shrink-0 items-center justify-center rounded-xl bg-brand px-5 font-semibold text-brand-fg transition hover:brightness-110"
          >
            Send an email
          </a>
        </div>
        <p className="mt-4 text-sm text-muted">
          This opens your email app with a message addressed to CollabDocs.
        </p>
      </section>
    </div>
  );
}
