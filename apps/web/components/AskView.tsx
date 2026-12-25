'use client';

import { Sparkles } from 'lucide-react';
import { PageHeader } from './PageHeader';
import { useMutation } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { api, ApiClientError } from '@/lib/api';
import { Button } from './ui';

export function AskView() {
  const [question, setQuestion] = useState('');
  const ask = useMutation({ mutationFn: (value: string) => api.askWorkspace(value) });

  return (
    <div className="mx-auto w-full max-w-2xl px-6 py-10">
      <PageHeader
        icon={Sparkles}
        title="Ask CollabDocs AI"
        description="Answers come from documents you can open. Check important details in the linked sources."
      />
      <form
        className="mt-6 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (question.trim() && !ask.isPending) ask.mutate(question.trim());
        }}
      >
        <input
          aria-label="Your question"
          value={question}
          maxLength={1000}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="What did we decide about authentication?"
          className="h-11 min-w-0 flex-1 rounded-lg border border-line-strong bg-surface px-3 text-sm focus:border-brand focus:shadow-ring focus:outline-none"
        />
        <Button type="submit" size="lg" variant="primary" loading={ask.isPending}>
          Ask
        </Button>
      </form>

      <div aria-live="polite" className="mt-6 space-y-4 text-sm">
        {ask.error ? (
          <p className="text-danger">
            {ask.error instanceof ApiClientError ? ask.error.message : 'Something went wrong'}
          </p>
        ) : null}
        {ask.data ? (
          <>
            <p className="whitespace-pre-wrap leading-relaxed">{ask.data.answer}</p>
            {ask.data.sources.length > 0 ? (
              <div>
                <h2 className="font-semibold">Sources</h2>
                <ul className="mt-1 list-disc pl-5">
                  {ask.data.sources.map((source) => (
                    <li key={source.docId}>
                      <Link href={`/d/${source.docId}`} className="text-brand-ink underline">
                        {source.title}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </>
        ) : null}
      </div>
    </div>
  );
}
