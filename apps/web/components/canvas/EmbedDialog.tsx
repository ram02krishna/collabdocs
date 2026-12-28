'use client';

import { useState } from 'react';
import { parseEmbed } from '@/lib/canvas/tools';
import { Button, Input, Modal } from '../ui';

export function EmbedDialog({
  open,
  onOpenChange,
  onInsert,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onInsert: (url: string) => void;
}) {
  const [value, setValue] = useState('');
  const info = parseEmbed(value);
  const submit = () => {
    if (!info) return;
    onInsert(info.url);
    setValue('');
    onOpenChange(false);
  };
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Web embed"
      description="YouTube, Vimeo, Loom, Figma, CodePen, Spotify and Google Docs links play on the canvas. Other links become a card."
    >
      <div className="mt-4 flex gap-2">
        <Input
          autoFocus
          aria-label="Link to embed"
          placeholder="https://"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && submit()}
        />
        <Button variant="primary" disabled={!info} onClick={submit}>
          Embed
        </Button>
      </div>
    </Modal>
  );
}
