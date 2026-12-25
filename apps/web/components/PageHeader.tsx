import type { LucideIcon } from 'lucide-react';

export function PageHeader({
  icon: Icon,
  title,
  description,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
}) {
  return (
    <header className="dot-grid animate-slide-up rounded-3xl border border-brand-line/60 bg-gradient-to-br from-surface via-surface to-brand-soft/35 p-6 shadow-card sm:p-8">
      <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand text-brand-fg shadow-lift transition-transform duration-300 hover:-rotate-3 hover:scale-105">
        <Icon className="h-5 w-5" aria-hidden />
      </span>
      <h1 className="mt-5 text-3xl font-extrabold tracking-tight sm:text-4xl">{title}</h1>
      <p className="mt-2 max-w-prose text-base leading-relaxed text-muted">{description}</p>
    </header>
  );
}
