'use client';

import { useEffect, useState } from 'react';
import type { Role } from '@collabdocs/shared';
import { CanvasCollabClient } from '@/lib/collab/canvasClient';
import { CanvasWorkspace } from './canvas/CanvasWorkspace';

interface CollaborativeCanvasProps {
  docId: string;
  title: string;
  role: Role;
  user: { id: string; name: string };
}

/**
 * Owns the client's lifecycle. Created in an effect (not during render) so React StrictMode's
 * simulated unmount/remount cannot leave the canvas bound to a destroyed client.
 */
export function CollaborativeCanvas({ docId, role, user }: CollaborativeCanvasProps) {
  const [client, setClient] = useState<CanvasCollabClient | null>(null);

  useEffect(() => {
    const created = new CanvasCollabClient(docId, { id: user.id, name: user.name });
    setClient(created);
    return () => {
      created.destroy();
      setClient((current) => (current === created ? null : current));
    };
  }, [docId, user.id, user.name]);

  if (!client) {
    return <div className="absolute inset-0 animate-pulse bg-subtle" aria-busy="true" />;
  }
  return (
    <CanvasWorkspace
      key={client.awareness.clientID}
      client={client}
      docId={docId}
      role={role}
      user={user}
    />
  );
}
