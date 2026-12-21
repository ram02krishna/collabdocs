'use client';

import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { getWebEnv } from '@/lib/env';
import { useTheme } from './ThemeProvider';

interface GoogleCredentialResponse {
  credential?: string;
}

interface GoogleIdentityAccounts {
  id: {
    initialize: (config: {
      client_id: string;
      callback: (response: GoogleCredentialResponse) => void;
    }) => void;
    renderButton: (
      parent: HTMLElement,
      options: {
        theme?: 'outline' | 'filled_blue' | 'filled_black';
        size?: 'large' | 'medium' | 'small';
        text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin';
        shape?: 'rectangular' | 'pill' | 'circle' | 'square';
        width?: number;
        logo_alignment?: 'left' | 'center';
      },
    ) => void;
  };
}

declare global {
  interface Window {
    google?: {
      accounts?: GoogleIdentityAccounts;
    };
  }
}

const GSI_SCRIPT_SRC = 'https://accounts.google.com/gsi/client';

let scriptPromise: Promise<void> | null = null;

function loadGsiScript(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.google?.accounts?.id) return Promise.resolve();
  if (scriptPromise) return scriptPromise;

  scriptPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${GSI_SCRIPT_SRC}"]`);
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Failed to load Google Sign-In')), {
        once: true,
      });
      return;
    }

    const script = document.createElement('script');
    script.src = GSI_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      scriptPromise = null;
      reject(new Error('Failed to load Google Sign-In'));
    };
    document.head.appendChild(script);
  });

  return scriptPromise;
}

export function GoogleSignInButton({
  onCredential,
  onError,
  text = 'continue_with',
  disabled = false,
}: {
  onCredential: (credential: string) => void;
  onError?: (message: string) => void;
  text?: 'signin_with' | 'signup_with' | 'continue_with';
  disabled?: boolean;
}) {
  const { resolved } = useTheme();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const callbackRef = useRef(onCredential);
  const errorRef = useRef(onError);
  callbackRef.current = onCredential;
  errorRef.current = onError;

  const [clientId, setClientId] = useState<string | null>(
    () => getWebEnv().NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? null,
  );
  const [configLoaded, setConfigLoaded] = useState(() =>
    Boolean(getWebEnv().NEXT_PUBLIC_GOOGLE_CLIENT_ID),
  );
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    if (clientId) return;
    let active = true;
    api
      .authConfig()
      .then((cfg) => {
        if (!active) return;
        setClientId(cfg.googleClientId);
        setConfigLoaded(true);
      })
      .catch(() => {
        if (!active) return;
        setConfigLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [clientId]);

  useEffect(() => {
    if (!clientId || !containerRef.current) return;
    let active = true;
    const container = containerRef.current;

    loadGsiScript()
      .then(() => {
        if (!active || !window.google?.accounts?.id) return;
        container.innerHTML = '';
        window.google.accounts.id.initialize({
          client_id: clientId,
          callback: (response) => {
            if (response.credential) {
              callbackRef.current(response.credential);
            } else {
              errorRef.current?.('Google Sign-In did not return a credential.');
            }
          },
        });
        window.google.accounts.id.renderButton(container, {
          theme: resolved === 'dark' ? 'filled_black' : 'outline',
          size: 'large',
          text,
          shape: 'rectangular',
          width: Math.min(360, Math.max(220, container.clientWidth || 320)),
          logo_alignment: 'left',
        });
      })
      .catch(() => {
        if (!active) return;
        setLoadFailed(true);
        errorRef.current?.('Could not load Google Sign-In. Check your internet connection.');
      });

    return () => {
      active = false;
    };
  }, [clientId, text, resolved]);

  if (configLoaded && !clientId) {
    return (
      <div className="rounded-xl border border-dashed border-line bg-subtle/60 px-3.5 py-2.5 text-center text-xs text-muted">
        Google Sign-In requires <code className="font-mono text-[11px]">GOOGLE_CLIENT_ID</code> to
        be configured on the server.
      </div>
    );
  }

  if (loadFailed) {
    return (
      <div className="rounded-xl border border-dashed border-danger/40 bg-danger-soft/50 px-3.5 py-2.5 text-center text-xs text-danger">
        Unable to load Google Sign-In button.
      </div>
    );
  }

  return (
    <div
      className={
        disabled
          ? 'pointer-events-none flex w-full justify-center opacity-50'
          : 'flex w-full justify-center'
      }
    >
      <div ref={containerRef} className="flex min-h-[42px] w-full justify-center" />
    </div>
  );
}
