'use client';

import { FileUp } from 'lucide-react';
import { PageHeader } from './PageHeader';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ApiClientError, importPdf } from '@/lib/api';
import { Button } from './ui';
import { useWorkspace } from './WorkspaceProvider';

const MAX_BYTES = 10 * 1024 * 1024;

export function ImportPdfView() {
  const { activeWorkspace } = useWorkspace();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const tooBig = file !== null && file.size > MAX_BYTES;

  const choose = (next: File | undefined) => {
    upload.reset();
    setFile(next ?? null);
  };

  const upload = useMutation({
    mutationFn: (input: { workspaceId: string; file: File }) =>
      importPdf(input.workspaceId, input.file),
    onSuccess: async (docId) => {
      await queryClient.invalidateQueries({ queryKey: ['documents'] });
      router.push(`/d/${docId}`);
    },
  });

  return (
    <div className="mx-auto w-full max-w-2xl px-6 py-10">
      <PageHeader
        icon={FileUp}
        title="Document a PDF"
        description="Upload notes, a report or a whiteboard export, up to 10 MB. CollabDocs AI reads the whole file. Check the result against your PDF, because AI can make mistakes."
      />

      <label
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          if (!upload.isPending) choose(e.dataTransfer.files[0]);
        }}
        className="mt-6 flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-line-strong bg-surface px-6 py-10 text-center transition-colors focus-within:border-brand hover:border-brand hover:bg-brand-soft"
      >
        <FileUp className="h-7 w-7 text-brand-ink" aria-hidden />
        <span className="max-w-full break-all text-base font-semibold">
          {file ? file.name : 'Drop a PDF here, or click to choose'}
        </span>
        <span className="text-xs text-muted">PDF only, up to 10 MB</span>
        <input
          type="file"
          accept="application/pdf"
          disabled={upload.isPending}
          onChange={(e) => choose(e.target.files?.[0])}
          className="sr-only"
        />
      </label>
      {tooBig ? <p className="mt-2 text-sm text-danger">That file is over 10 MB.</p> : null}

      <Button
        variant="primary"
        size="lg"
        className="mt-4 w-full"
        loading={upload.isPending}
        disabled={!file || tooBig || !activeWorkspace}
        onClick={() => {
          if (file && activeWorkspace) upload.mutate({ workspaceId: activeWorkspace.id, file });
        }}
      >
        Create documentation
      </Button>

      <div aria-live="polite" className="mt-4 text-sm">
        {upload.isPending ? <p>Reading the PDF. This can take a minute or two.</p> : null}
        {upload.error ? (
          <p className="text-danger">
            {upload.error instanceof ApiClientError ? upload.error.message : 'The upload failed'}
          </p>
        ) : null}
      </div>
    </div>
  );
}
