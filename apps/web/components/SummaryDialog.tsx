'use client';

import { useMutation } from '@tanstack/react-query';
import { api, ApiClientError } from '@/lib/api';
import { Button, Modal } from './ui';

export function SummaryDialog({
  docId,
  open,
  onOpenChange,
}: {
  docId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const summarize = useMutation({ mutationFn: () => api.summarizeDocument(docId) });
  const { data, error, isPending } = summarize;

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!next) summarize.reset();
        onOpenChange(next);
      }}
      title="CollabDocs AI summary"
      description="CollabDocs AI reads this document to write the summary."
    >
      <div aria-live="polite" className="mt-4 space-y-3 text-sm">
        {error ? (
          <p className="text-danger">
            {error instanceof ApiClientError ? error.message : 'Could not summarize the document'}
          </p>
        ) : null}
        {data ? (
          <>
            <p className="leading-relaxed">{data.summary}</p>
            <ul className="list-disc space-y-1 pl-5">
              {data.keyPoints.map((point, i) => (
                <li key={i}>{point}</li>
              ))}
            </ul>
            {data.truncated ? (
              <p className="text-muted">Only the first part of this long document was read.</p>
            ) : null}
          </>
        ) : null}
      </div>
      <div className="mt-4 flex justify-end">
        <Button variant="primary" loading={isPending} onClick={() => summarize.mutate()}>
          {data ? 'Regenerate' : 'Summarize'}
        </Button>
      </div>
    </Modal>
  );
}
