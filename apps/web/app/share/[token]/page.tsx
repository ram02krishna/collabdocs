'use client';

import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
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
        if (active) {
          router.replace(`/d/${res.docId}`);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof ApiClientError ? err.message : 'Unable to redeem share link');
        }
      }
    }
    if (params.token) {
      void redeem();
    }
    return () => {
      active = false;
    };
  }, [params.token, router]);

  return (
    <main className="flex min-h-screen items-center justify-center p-8">
      <div className="max-w-md rounded-xl border border-slate-200 p-6 text-center dark:border-slate-800">
        {error ? (
          <div className="space-y-3">
            <h1 className="text-lg font-semibold text-red-600">Share link invalid</h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">{error}</p>
          </div>
        ) : (
          <p className="text-sm text-slate-500">Joining shared document...</p>
        )}
      </div>
    </main>
  );
}
