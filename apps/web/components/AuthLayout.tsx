import { FileText, ShieldCheck, Users } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { ThemeToggle } from './ThemeProvider';
import { LogoMark } from './ui';

const FEATURES = [
  {
    icon: Users,
    title: 'Real-time collaboration',
    text: 'Edit together with live cursors and presence.',
  },
  {
    icon: FileText,
    title: 'Docs and canvases',
    text: 'Rich text, tables, tasks and an infinite whiteboard.',
  },
  {
    icon: ShieldCheck,
    title: 'Fine-grained access',
    text: 'Roles, share links and full version history.',
  },
];

function Cursor({ color, name, className }: { color: string; name: string; className?: string }) {
  return (
    <div className={className} aria-hidden>
      <svg
        width="18"
        height="22"
        viewBox="0 0 18 22"
        fill={color}
        stroke="#fff"
        strokeWidth="1.4"
        strokeLinejoin="round"
      >
        <path d="M1.5 1.5 L1.5 17 L6 13 L9 20 L12 18.8 L9 12.2 L15.5 12.2 Z" />
      </svg>
      <span
        className="ml-3.5 -mt-0.5 inline-block rounded-md px-1.5 py-0.5 text-[11px] font-semibold text-white"
        style={{ backgroundColor: color }}
      >
        {name}
      </span>
    </div>
  );
}

/** A static taste of the canvas: dotted grid, a few shapes, and two collaborators' cursors. */
export function CanvasPreview() {
  return (
    <div
      aria-hidden
      className="relative h-[300px] w-full max-w-[520px] overflow-hidden rounded-3xl bg-surface shadow-pop"
      style={{
        backgroundImage:
          'radial-gradient(circle at center, rgb(var(--dot)) 1.2px, transparent 2px)',
        backgroundSize: '20px 20px',
      }}
    >
      <div className="absolute left-1/2 top-3 flex -translate-x-1/2 items-center gap-1 rounded-2xl bg-surface p-1 shadow-float">
        {[0, 1, 2, 3, 4].map((i) => (
          <span
            key={i}
            className={i === 1 ? 'h-7 w-7 rounded-lg bg-brand' : 'h-7 w-7 rounded-lg bg-subtle'}
          />
        ))}
      </div>
      <svg viewBox="0 0 520 300" className="absolute inset-0 h-full w-full">
        <rect
          x="48"
          y="96"
          width="132"
          height="84"
          rx="12"
          fill="#ede9fe"
          stroke="rgb(var(--fg))"
          strokeWidth="2"
        />
        <text
          x="114"
          y="144"
          textAnchor="middle"
          fontSize="15"
          fontWeight="600"
          fill="#1f1f2e"
          style={{ fontFamily: 'inherit' }}
        >
          Ideas
        </text>
        <path
          d="M180 138 L270 138"
          stroke="rgb(var(--fg))"
          strokeWidth="2"
          strokeLinecap="round"
          fill="none"
        />
        <path
          d="M258 128 L272 138 L258 148"
          stroke="rgb(var(--fg))"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
        <ellipse
          cx="338"
          cy="138"
          rx="62"
          ry="42"
          fill="#dbeafe"
          stroke="rgb(var(--fg))"
          strokeWidth="2"
        />
        <text
          x="338"
          y="143"
          textAnchor="middle"
          fontSize="15"
          fontWeight="600"
          fill="#1f1f2e"
          style={{ fontFamily: 'inherit' }}
        >
          Plan
        </text>
        <g transform="rotate(-4 400 228)">
          <rect x="350" y="196" width="120" height="84" rx="4" fill="#fef08a" />
          <text
            x="364"
            y="224"
            fontSize="15"
            fill="#1f1f2e"
            style={{ fontFamily: 'Kalam, cursive' }}
          >
            Ship it!
          </text>
        </g>
        <rect
          x="334"
          y="86"
          width="9"
          height="9"
          rx="2.5"
          fill="rgb(var(--surface))"
          stroke="rgb(var(--brand))"
          strokeWidth="1.5"
        />
      </svg>
      <Cursor
        color="#7059f0"
        name="Maya"
        className="absolute left-[29%] top-[188px] animate-float"
      />
      <Cursor
        color="#059669"
        name="Dev"
        className="absolute left-[77%] top-[70px] animate-float [animation-delay:-3s]"
      />
    </div>
  );
}

export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="grid min-h-screen bg-surface lg:grid-cols-[1.05fr_1fr]">
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-bg p-12 lg:flex">
        <div className="pointer-events-none absolute -left-32 -top-32 h-[420px] w-[420px] rounded-full bg-brand/10 blur-3xl" />
        <Link
          href="/signin"
          className="relative flex w-fit items-center gap-2.5 text-lg font-bold tracking-tight rounded-lg"
        >
          <LogoMark /> CollabDocs
        </Link>

        <div className="relative space-y-10">
          <h2 className="max-w-md text-[40px] font-bold leading-[1.1] tracking-tight">
            Write, plan and sketch together, <span className="text-brand">live.</span>
          </h2>
          <CanvasPreview />
        </div>

        <ul className="relative grid grid-cols-3 gap-6">
          {FEATURES.map(({ icon: Icon, title, text }) => (
            <li key={title}>
              <span className="mb-3 flex h-9 w-9 items-center justify-center rounded-xl bg-brand-soft text-brand-ink">
                <Icon className="h-[18px] w-[18px]" />
              </span>
              <span className="block text-sm font-semibold">{title}</span>
              <span className="mt-0.5 block text-xs leading-relaxed text-muted">{text}</span>
            </li>
          ))}
        </ul>
      </aside>

      <section className="relative flex items-center justify-center px-5 py-12 sm:px-10">
        <div className="absolute right-4 top-4">
          <ThemeToggle />
        </div>
        <div className="w-full max-w-sm animate-slide-up">
          <Link
            href="/signin"
            className="mb-10 flex w-fit items-center gap-2.5 text-lg font-bold tracking-tight lg:hidden rounded-lg"
          >
            <LogoMark /> CollabDocs
          </Link>
          {children}
        </div>
      </section>
    </main>
  );
}
