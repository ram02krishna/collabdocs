'use client';

import { Link2, TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { LogoMark, Spinner } from '@/components/ui';
import { api, ApiClientError } from '@/lib/api';

export default function RedeemShareLinkPage() {
  const params = useParams<{ token: string }>();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function redeem() {
      try {
        const res = await api.redeemShareLink(params.token);
        if (active) router.replace(`/d/${res.docId}`);
      } catch (err) {
        if (active)
          setError(err instanceof ApiClientError ? err.message : 'Unable to redeem share link');
      }
    }
    if (params.token) void redeem();
    return () => {
      active = false;
    };
  }, [params.token, router]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-bg p-6">
      <div className="w-full max-w-sm animate-slide-up rounded-3xl bg-surface p-8 text-center shadow-pop">
        <LogoMark className="mx-auto mb-6 h-10 w-10" />
        {error ? (
          <div className="space-y-3">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-danger-soft text-danger">
              <TriangleAlert className="h-6 w-6" />
            </div>
            <h1 className="text-lg font-semibold">Share link unavailable</h1>
            <p className="text-sm text-muted">{error}</p>
            <Link
              href="/home"
              className="inline-block pt-2 text-sm font-semibold text-brand-ink hover:underline"
            >
              Go to your documents
            </Link>
          </div>
        ) : (
          <div className="space-y-3">
            <Spinner className="mx-auto h-6 w-6" />
            <h1 className="flex items-center justify-center gap-2 text-base font-medium">
              <Link2 className="h-4 w-4 text-muted" /> Joining shared document…
            </h1>
          </div>
        )}
      </div>
    </main>
  );
}
