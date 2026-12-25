'use client';

import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { useAuth } from './AuthProvider';
import { Skeleton } from './ui';

export function LandingHeroActions() {
  const { user, isLoading } = useAuth();

  return (
    <>
      <div className="mt-8 flex flex-wrap items-center gap-3">
        {isLoading ? (
          <div role="status" aria-label="Checking sign-in status">
            <Skeleton className="h-12 w-40 rounded-xl" />
          </div>
        ) : (
          <Link
            href={user ? '/home' : '/register'}
            className="inline-flex h-12 items-center gap-2 rounded-xl bg-brand px-6 font-semibold text-brand-fg shadow-lift transition-colors hover:brightness-110"
          >
            {user ? 'Open workspace' : 'Start creating'}
            <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        )}
        <Link
          href="#features"
          className="inline-flex h-12 items-center rounded-xl px-5 font-semibold text-fg transition hover:bg-hover"
        >
          Explore features
        </Link>
      </div>
      {!isLoading && !user ? (
        <p className="mt-4 text-sm text-muted">
          Already have an account?{' '}
          <Link
            href="/signin"
            className="font-semibold text-brand-ink underline-offset-4 hover:underline"
          >
            Sign in
          </Link>
        </p>
      ) : null}
    </>
  );
}

export function LandingFinalAction() {
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div role="status" aria-label="Checking sign-in status">
        <Skeleton className="h-12 w-36 rounded-xl" />
      </div>
    );
  }

  return (
    <Link
      href={user ? '/home' : '/register'}
      className="inline-flex h-12 shrink-0 items-center gap-2 rounded-xl bg-brand-fg px-6 font-semibold text-brand transition hover:brightness-95"
    >
      {user ? 'Open workspace' : 'Get started'}
      <ArrowRight className="h-4 w-4" aria-hidden />
    </Link>
  );
}
