import Link from 'next/link';
import { FileQuestion } from 'lucide-react';

export default function NotFound() {
  return (
    <main className="flex min-h-screen animate-fade-in flex-col items-center justify-center bg-bg px-6 text-center">
      <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-soft text-brand-ink">
        <FileQuestion className="h-7 w-7" />
      </div>
      <h1 className="text-2xl font-bold tracking-tight">Page not found</h1>
      <p className="mt-2 max-w-sm text-sm text-muted">
        The page you are looking for does not exist or may have been moved.
      </p>
      <Link
        href="/"
        className="mt-6 inline-flex h-11 items-center rounded-xl bg-brand px-5 text-sm font-medium text-brand-fg shadow-[inset_0_1px_0_rgb(255_255_255/0.18),0_1px_2px_rgb(var(--shadow)/0.18)] transition hover:brightness-110 active:scale-[0.98]"
      >
        Back to documents
      </Link>
    </main>
  );
}
