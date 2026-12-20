'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export const TOPBAR_SLOT_ID = 'topbar-slot';
export const TOPBAR_ACTIONS_ID = 'topbar-actions';

function usePortalTarget(id: string): HTMLElement | null {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setSlot(document.getElementById(id));
  }, [id]);
  return slot;
}

/** Renders children into the shell header's breadcrumb area. */
export function TopBarPortal({ children }: { children: ReactNode }) {
  const slot = usePortalTarget(TOPBAR_SLOT_ID);
  return slot ? createPortal(children, slot) : null;
}

/** Renders children into the right-hand side of the shell header (status, presence, share). */
export function TopBarActionsPortal({ children }: { children: ReactNode }) {
  const slot = usePortalTarget(TOPBAR_ACTIONS_ID);
  return slot ? createPortal(children, slot) : null;
}
