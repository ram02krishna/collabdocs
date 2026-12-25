import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, FileText, FileUp, Sparkles, Workflow } from 'lucide-react';
import { CanvasPreview } from '@/components/AuthLayout';
import { LandingFinalAction, LandingHeroActions } from '@/components/LandingActions';
import { USE_CASES } from '@/lib/content';

export const metadata: Metadata = {
  title: { absolute: 'CollabDocs: write, plan and sketch together' },
  description: 'Collaborative documents, visual planning and AI tools for teams and students.',
};

const FEATURES = [
  {
    icon: FileText,
    title: 'Write together',
    text: 'Shape documents side by side with live cursors, comments and version history.',
  },
  {
    icon: Sparkles,
    title: 'Get help from AI',
    text: 'Summarize a draft, pull out action items, or ask questions with linked sources.',
  },
  {
    icon: Workflow,
    title: 'Make ideas visible',
    text: 'Map a plan on a shared canvas or turn a described process into an editable diagram.',
  },
  {
    icon: FileUp,
    title: 'Bring your work in',
    text: 'Import a PDF and turn it into a structured, editable document.',
  },
];

export default function LandingPage() {
  return (
    <>
      <section className="animate-slide-up relative isolate grid gap-12 overflow-hidden rounded-3xl border border-line bg-surface px-6 py-10 shadow-pop sm:px-10 sm:py-12 lg:grid-cols-[0.95fr_1.05fr] lg:items-center lg:px-14 lg:py-14">
        <div
          aria-hidden
          className="dot-grid pointer-events-none absolute inset-y-0 right-0 -z-10 w-2/3 opacity-40 [mask-image:linear-gradient(to_left,black,transparent)]"
        />
        <div className="max-w-xl">
          <span className="inline-flex items-center gap-2 rounded-full border border-brand-line bg-brand-soft px-3.5 py-1.5 text-sm font-semibold text-brand-ink">
            <Sparkles className="h-4 w-4" aria-hidden />
            One shared space for the work in progress
          </span>
          <h1 className="mt-7 text-5xl font-extrabold leading-[0.98] tracking-[-0.055em] sm:text-6xl xl:text-7xl">
            Make room for your <span className="text-brand-ink">best ideas.</span>
          </h1>
          <p className="mt-6 max-w-lg text-lg leading-relaxed text-muted sm:text-xl">
            Bring documents, visual plans and helpful AI together—so your team can go from a rough
            thought to a finished piece of work.
          </p>
          <LandingHeroActions />
        </div>

        <div className="relative mx-auto w-full max-w-[560px] animate-fade-in [animation-delay:100ms] lg:ml-auto">
          <div
            aria-hidden
            className="absolute -inset-4 -z-10 rounded-[2rem] bg-brand/10 blur-2xl"
          />
          <div className="rounded-3xl border border-line bg-bg p-3 shadow-lift sm:p-4">
            <div className="flex items-center justify-between gap-3 px-1 pb-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-brand-ink">
                  <FileText className="h-4 w-4" aria-hidden />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">Team workspace</p>
                  <p className="text-xs text-muted">Planning canvas</p>
                </div>
              </div>
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 text-xs font-medium text-muted">
                <span className="h-1.5 w-1.5 rounded-full bg-success" />
                Shared
              </span>
            </div>
            <CanvasPreview />
            <div className="flex items-center justify-between gap-3 px-1 pt-3 text-xs text-muted">
              <span>Ideas, plans and notes in one place</span>
              <span className="font-medium text-brand-ink">Canvas preview</span>
            </div>
          </div>
        </div>
      </section>

      <section id="features" className="scroll-mt-8 py-20 sm:py-24">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-sm font-bold uppercase tracking-[0.16em] text-brand-ink">
            From first thought to final draft
          </p>
          <h2 className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl">
            Everything your ideas need to move forward
          </h2>
          <p className="mt-4 text-lg text-muted">
            A flexible workspace for writing, planning and figuring things out together.
          </p>
        </div>
        <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map(({ icon: Icon, title, text }, index) => (
            <article
              key={title}
              style={{ animationDelay: `${index * 70}ms` }}
              className="rounded-2xl border border-line bg-surface p-6 shadow-card"
            >
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-soft text-brand-ink">
                <Icon className="h-5 w-5" aria-hidden />
              </span>
              <h3 className="mt-5 text-lg font-bold">{title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted">{text}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="border-t border-line py-16 sm:py-20">
        <div className="flex flex-wrap items-end justify-between gap-5">
          <div>
            <p className="text-sm font-bold uppercase tracking-[0.16em] text-brand-ink">
              Built for your kind of work
            </p>
            <h2 className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl">
              Start with what you need
            </h2>
          </div>
          <p className="max-w-md text-muted">
            From class projects to product specs, keep the conversation and the work connected.
          </p>
        </div>
        <div className="mt-8 grid gap-4 md:grid-cols-3">
          {Object.entries(USE_CASES).map(([slug, item]) => (
            <Link
              key={slug}
              href={`/use-cases/${slug}`}
              className="group rounded-2xl border border-line bg-surface p-6 shadow-card transition-colors hover:border-brand-line hover:shadow-lift"
            >
              <span className="flex items-center justify-between gap-3">
                <span className="text-lg font-bold">{item.name}</span>
                <ArrowRight
                  className="h-4 w-4 text-muted transition group-hover:translate-x-1 group-hover:text-brand-ink"
                  aria-hidden
                />
              </span>
              <span className="mt-2 block text-sm font-medium text-brand-ink">{item.headline}</span>
              <span className="mt-2 block text-sm leading-relaxed text-muted">{item.intro}</span>
            </Link>
          ))}
        </div>
      </section>

      <section className="animate-slide-up relative isolate overflow-hidden rounded-3xl bg-brand px-6 py-10 text-brand-fg sm:px-10 sm:py-12">
        <div
          aria-hidden
          className="dot-grid pointer-events-none absolute inset-0 -z-10 opacity-20"
        />
        <div className="flex flex-col items-start justify-between gap-7 sm:flex-row sm:items-center">
          <div className="max-w-2xl">
            <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">
              Your next great idea deserves a shared space.
            </h2>
            <p className="mt-3 max-w-xl text-brand-fg/80">
              Start a document, open a canvas and bring your team into the process.
            </p>
          </div>
          <LandingFinalAction />
        </div>
      </section>
    </>
  );
}
