'use client';

import { Eye, EyeOff } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState, type ComponentPropsWithoutRef, type FormEvent } from 'react';
import { ApiClientError } from '@/lib/api';
import { safeNextPath } from '@/lib/nav';
import { useAuth } from './AuthProvider';
import { AuthLayout } from './AuthLayout';
import { Button, Field, Input } from './ui';

interface PasswordInputProps extends Omit<ComponentPropsWithoutRef<typeof Input>, 'type'> {
  fieldLabel?: string;
}

function PasswordInput({ fieldLabel = 'password', className, ...props }: PasswordInputProps) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <Input
        {...props}
        type={visible ? 'text' : 'password'}
        className={className ? `${className} pr-10` : 'pr-10'}
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? `Hide ${fieldLabel}` : `Show ${fieldLabel}`}
        aria-pressed={visible}
        className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted transition-colors hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
      >
        {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  );
}

export function AuthForm({ mode }: { mode: 'login' | 'register' }) {
  const { login, register } = useAuth();
  const router = useRouter();
  const search = useSearchParams();
  const next = safeNextPath(search.get('next'));
  const isLogin = mode === 'login';

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const showDemoBanner = isLogin && process.env.NEXT_PUBLIC_DEMO_MODE === 'true';

  async function run(action: () => Promise<unknown>) {
    setError(null);
    setSubmitting(true);
    try {
      await action();
      router.replace(next);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Something went wrong. Please try again.',
      );
      setSubmitting(false);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!isLogin && password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    void run(() => (isLogin ? login({ email, password }) : register({ name, email, password })));
  }

  const authQuery = next === '/' ? '' : `?next=${encodeURIComponent(next)}`;

  return (
    <AuthLayout>
      <h1 className="text-[28px] font-bold leading-tight tracking-tight">
        {isLogin ? 'Welcome back' : 'Create your account'}
      </h1>
      <p className="mt-2 text-[15px] text-muted">
        {isLogin
          ? 'Sign in to continue to your workspace.'
          : 'Start collaborating in under a minute.'}
      </p>

      <form onSubmit={onSubmit} className="mt-8 space-y-5" noValidate={false}>
        {error ? (
          <div
            role="alert"
            className="rounded-xl bg-danger-soft px-3.5 py-3 text-sm font-medium text-danger ring-1 ring-danger/20"
          >
            {error}
          </div>
        ) : null}

        {!isLogin ? (
          <Field label="Name" htmlFor="name">
            <Input
              id="name"
              required
              maxLength={100}
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Your full name"
            />
          </Field>
        ) : null}

        <Field label="Email" htmlFor="email">
          <Input
            id="email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@company.com"
          />
        </Field>

        <Field
          label="Password"
          htmlFor="password"
          hint={isLogin ? undefined : 'At least 8 characters.'}
        >
          <PasswordInput
            id="password"
            required
            minLength={isLogin ? undefined : 8}
            maxLength={128}
            autoComplete={isLogin ? 'current-password' : 'new-password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
          />
        </Field>

        {!isLogin ? (
          <Field label="Confirm password" htmlFor="confirm-password">
            <PasswordInput
              id="confirm-password"
              fieldLabel="confirm password"
              required
              minLength={8}
              maxLength={128}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="••••••••"
            />
          </Field>
        ) : null}

        <Button type="submit" variant="primary" size="lg" className="w-full" loading={submitting}>
          {isLogin ? 'Sign in' : 'Create account'}
        </Button>
      </form>

      <p className="mt-6 text-center text-sm text-muted">
        {isLogin ? "Don't have an account? " : 'Already have an account? '}
        <Link
          href={`${isLogin ? '/register' : '/login'}${authQuery}`}
          className="font-semibold text-brand-ink hover:underline"
        >
          {isLogin ? 'Create one' : 'Sign in'}
        </Link>
      </p>

      {showDemoBanner ? (
        <div className="mt-8 rounded-2xl bg-subtle p-4 text-xs">
          <div className="text-[13px] font-semibold">Demo accounts</div>
          <p className="mt-0.5 text-muted">Sign in with seeded users to try multi-user sync.</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {['alice', 'bob'].map((who) => (
              <Button
                key={who}
                size="sm"
                disabled={submitting}
                onClick={() => {
                  setEmail(`${who}@collabdocs.dev`);
                  setPassword('Password123!');
                  void run(() =>
                    login({ email: `${who}@collabdocs.dev`, password: 'Password123!' }),
                  );
                }}
              >
                Demo {who === 'alice' ? 'Alice' : 'Bob'}
              </Button>
            ))}
          </div>
        </div>
      ) : null}
    </AuthLayout>
  );
}
