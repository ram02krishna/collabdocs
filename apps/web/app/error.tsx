'use client';

import { TriangleAlert } from 'lucide-react';

export default function GlobalError({ reset }: { reset: () => void }) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-bg px-6 text-center">
      <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-danger-soft text-danger">
        <TriangleAlert className="h-7 w-7" />
      </div>
      <h1 className="text-2xl font-bold tracking-tight">Something went wrong</h1>
      <p className="mt-2 max-w-sm text-sm text-muted">
        An unexpected error occurred. You can try again.
      </p>
      <button
        type="button"
        onClick={reset}
        className="mt-6 inline-flex h-11 items-center rounded-xl bg-brand px-5 text-sm font-medium text-brand-fg shadow-[inset_0_1px_0_rgb(255_255_255/0.18),0_1px_2px_rgb(var(--shadow)/0.18)] transition hover:brightness-110 active:scale-[0.98]"
      >
        Try again
      </button>
    </main>
  );
}
