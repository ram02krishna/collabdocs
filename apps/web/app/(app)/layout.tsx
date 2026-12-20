'use client';

import type { ReactNode } from 'react';
import { AppShell } from '@/components/AppShell';
import { WorkspaceProvider } from '@/components/WorkspaceProvider';

/** The shell lives in a layout so it persists across navigations (keeps workspace + scroll state). */
export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <WorkspaceProvider>
      <AppShell>{children}</AppShell>
    </WorkspaceProvider>
  );
}
