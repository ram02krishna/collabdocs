import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { MarketingHeader } from '@/components/MarketingHeader';
import { LogoMark } from '@/components/ui';
import { USE_CASES } from '@/lib/content';
import { SITE } from '@/lib/site';

const FOOTER_LINKS = [
  { href: '/blog', label: 'Blog' },
  { href: '/changelog', label: 'Changelog' },
];

export default function MarketingLayout({ children }: { children: ReactNode }) {
  return (
    <div className="marketing-shell flex min-h-screen flex-col">
      <MarketingHeader />

      <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-10">{children}</main>

      <footer className="mt-16 border-t border-line bg-surface/50">
        <div className="mx-auto grid max-w-6xl gap-10 px-5 py-10 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr]">
          <div className="sm:col-span-2 lg:col-span-1">
            <Link
              href="/"
              className="group inline-flex items-center gap-3 rounded-2xl py-1 font-display font-extrabold tracking-tight"
            >
              <LogoMark className="h-12 w-12 rounded-2xl shadow-card transition-[transform,box-shadow] duration-300 ease-out group-hover:-rotate-6 group-hover:scale-110 group-hover:shadow-ring" />
              <span className="text-3xl transition-[color,letter-spacing] duration-300 group-hover:tracking-wide group-hover:text-brand-ink sm:text-4xl">
                {SITE.name}
              </span>
              <ArrowUpRight
                className="h-5 w-5 -translate-x-1 translate-y-1 text-brand-ink opacity-0 transition-all duration-300 group-hover:translate-x-0 group-hover:translate-y-0 group-hover:opacity-100 group-focus-visible:translate-x-0 group-focus-visible:translate-y-0 group-focus-visible:opacity-100"
                aria-hidden
              />
            </Link>
            <p className="mt-3 max-w-xs text-sm leading-relaxed text-muted">
              A shared space to write, plan and sketch together.
            </p>
          </div>

          <nav aria-label="Explore" className="grid content-start gap-2 text-sm">
            <h2 className="mb-1 font-semibold">Explore</h2>
            {FOOTER_LINKS.map(({ href, label }) => (
              <Link key={href} href={href} className="w-fit text-muted hover:text-fg">
                {label}
              </Link>
            ))}
            {Object.entries(USE_CASES).map(([slug, item]) => (
              <Link
                key={slug}
                href={`/use-cases/${slug}`}
                className="w-fit text-muted hover:text-fg"
              >
                For {item.name.toLowerCase()}
              </Link>
            ))}
          </nav>

          <nav aria-label="Company" className="grid content-start gap-2 text-sm">
            <h2 className="mb-1 font-semibold">Company</h2>
            <Link href="/contact" className="w-fit text-muted hover:text-fg">
              Contact
            </Link>
            <Link href="/privacy" className="w-fit text-muted hover:text-fg">
              Privacy policy
            </Link>
            <Link href="/terms" className="w-fit text-muted hover:text-fg">
              Terms of service
            </Link>
          </nav>
        </div>
        <div className="border-t border-line">
          <p className="mx-auto max-w-6xl px-5 py-4 text-xs text-muted">
            © {new Date().getFullYear()} {SITE.name}
          </p>
        </div>
      </footer>
    </div>
  );
}
