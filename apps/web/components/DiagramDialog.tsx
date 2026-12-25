'use client';

import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { api, ApiClientError } from '@/lib/api';
import type { DiagramData } from '@/lib/canvas/diagram';
import { Button, Modal } from './ui';

export function DiagramDialog({
  docId,
  open,
  onOpenChange,
  onDiagram,
}: {
  docId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDiagram: (data: DiagramData) => void;
}) {
  const [prompt, setPrompt] = useState('');
  const generate = useMutation({ mutationFn: () => api.generateDiagram(docId, prompt.trim()) });

  const close = (next: boolean) => {
    if (!next) generate.reset();
    onOpenChange(next);
  };

  return (
    <Modal
      open={open}
      onOpenChange={close}
      title="Draw with CollabDocs AI"
      description="Describe a process. CollabDocs AI turns your description into a diagram."
    >
      <textarea
        aria-label="Describe the diagram"
        value={prompt}
        maxLength={1000}
        rows={3}
        onChange={(e) => setPrompt(e.target.value)}
        placeholder="The login flow, including what happens with a wrong password"
        className="mt-4 w-full rounded-lg border border-line-strong bg-surface p-3 text-sm focus:border-brand focus:shadow-ring focus:outline-none"
      />
      {generate.error ? (
        <p className="mt-2 text-sm text-danger">
          {generate.error instanceof ApiClientError
            ? generate.error.message
            : 'Could not draw the diagram'}
        </p>
      ) : null}
      <div className="mt-4 flex justify-end">
        <Button
          variant="primary"
          loading={generate.isPending}
          disabled={!prompt.trim()}
          onClick={() =>
            // These callbacks are skipped if the dialog was closed meanwhile.
            generate.mutate(undefined, {
              onSuccess: (data) => {
                onDiagram(data);
                close(false);
              },
            })
          }
        >
          Draw
        </Button>
      </div>
    </Modal>
  );
}
