'use client';

import { ArrowLeft, MailCheck } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { api, ApiClientError } from '@/lib/api';
import { formatTimer } from '@/lib/cn';
import { safeNextPath } from '@/lib/nav';
import { useAuth } from './AuthProvider';
import { AuthLayout } from './AuthLayout';
import { GoogleSignInButton } from './GoogleSignInButton';
import { OtpInput } from './OtpInput';
import { PasswordInput } from './PasswordInput';
import { Button, Field, Input } from './ui';

export function AuthForm({ mode }: { mode: 'login' | 'register' }) {
  const { login, register, verifyRegisterOtp, loginWithGoogle } = useAuth();
  const router = useRouter();
  const search = useSearchParams();
  const next = safeNextPath(search.get('next'), '/home');
  const isLogin = mode === 'login';

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [otpStep, setOtpStep] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [expiresIn, setExpiresIn] = useState(0);
  const [info, setInfo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const showDemoBanner = isLogin && process.env.NEXT_PUBLIC_DEMO_MODE === 'true';

  useEffect(() => {
    if (!otpStep || (cooldown <= 0 && expiresIn <= 0)) return;
    const id = window.setInterval(() => {
      setCooldown((c) => Math.max(0, c - 1));
      setExpiresIn((e) => Math.max(0, e - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [otpStep, cooldown, expiresIn]);

  async function runAndRedirect(action: () => Promise<unknown>) {
    setError(null);
    setInfo(null);
    setSubmitting(true);
    try {
      await action();
      router.replace(next);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Something went wrong. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (isLogin) {
      await runAndRedirect(() => login({ email, password }));
      return;
    }

    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setError(null);
    setInfo(null);
    setSubmitting(true);
    try {
      const res = await register({ name, email, password });
      setEmail(res.email ?? email.trim().toLowerCase());
      setOtpCode('');
      setCooldown(res.cooldownSeconds);
      setExpiresIn(res.expiresInSeconds);
      setOtpStep(true);
      setInfo('We sent a 6-digit verification code to your email.');
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Something went wrong. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function onVerifyOtp(e: FormEvent) {
    e.preventDefault();
    if (otpCode.length !== 6) {
      setError('Please enter the 6-digit verification code.');
      return;
    }
    await runAndRedirect(() => verifyRegisterOtp({ email, code: otpCode }));
  }

  async function onResendOtp() {
    if (cooldown > 0 || resending) return;
    setError(null);
    setInfo(null);
    setResending(true);
    try {
      const res = await api.resendRegisterOtp({ email });
      setCooldown(res.cooldownSeconds);
      setExpiresIn(res.expiresInSeconds);
      setOtpCode('');
      setInfo('A new verification code has been sent to your email.');
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Could not resend code. Please try again.',
      );
    } finally {
      setResending(false);
    }
  }

  const authQuery = next === '/' ? '' : `?next=${encodeURIComponent(next)}`;

  if (!isLogin && otpStep) {
    return (
      <AuthLayout>
        <button
          type="button"
          onClick={() => {
            setOtpStep(false);
            setError(null);
            setInfo(null);
          }}
          className="mb-5 inline-flex items-center gap-1.5 text-sm font-medium text-muted transition hover:text-fg"
        >
          <ArrowLeft className="h-4 w-4" />
          Back
        </button>

        <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-2xl bg-brand-soft text-brand-ink">
          <MailCheck className="h-5 w-5" />
        </div>
        <h1 className="text-[28px] font-bold leading-tight tracking-tight">Verify your email</h1>
        <p className="mt-2 text-[15px] text-muted">
          Enter the 6-digit code sent to <span className="font-semibold text-fg">{email}</span>.
        </p>

        <form onSubmit={onVerifyOtp} className="mt-7 space-y-5">
          {error ? (
            <div
              role="alert"
              className="rounded-xl bg-danger-soft px-3.5 py-3 text-sm font-medium text-danger ring-1 ring-danger/20"
            >
              {error}
            </div>
          ) : null}
          {info ? (
            <div className="rounded-xl bg-brand-soft/60 px-3.5 py-3 text-sm font-medium text-brand-ink ring-1 ring-brand/15">
              {info}
            </div>
          ) : null}

          <OtpInput value={otpCode} onChange={setOtpCode} disabled={submitting} />

          <div className="flex items-center justify-between text-xs text-muted">
            <span>{expiresIn > 0 ? `Expires in ${formatTimer(expiresIn)}` : 'Code expired'}</span>
            <button
              type="button"
              onClick={() => void onResendOtp()}
              disabled={cooldown > 0 || resending}
              className="font-semibold text-brand-ink transition hover:underline disabled:cursor-not-allowed disabled:text-muted disabled:no-underline"
            >
              {resending
                ? 'Sending...'
                : cooldown > 0
                  ? `Resend code in ${cooldown}s`
                  : 'Resend code'}
            </button>
          </div>

          <Button
            type="submit"
            variant="primary"
            size="lg"
            className="w-full"
            loading={submitting}
            disabled={otpCode.length !== 6}
          >
            Verify &amp; create account
          </Button>
        </form>
      </AuthLayout>
    );
  }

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
      <div
        role="note"
        className="mt-5 rounded-xl border border-line bg-subtle px-3.5 py-3 text-xs leading-relaxed text-muted"
      >
        <span className="font-semibold text-fg">First request may take a moment.</span>{' '}
        Our backend is hosted on Render&apos;s free tier and can take 45–60 seconds to wake up.
      </div>

      <div className="mt-7">
        <GoogleSignInButton
          text={isLogin ? 'signin_with' : 'signup_with'}
          disabled={submitting}
          onCredential={(credential) => {
            void runAndRedirect(() => loginWithGoogle(credential));
          }}
          onError={(msg) => setError(msg)}
          footer={
            <div className="my-6 flex items-center gap-3 text-xs text-faint">
              <div className="h-px flex-1 bg-line" />
              <span>or continue with email</span>
              <div className="h-px flex-1 bg-line" />
            </div>
          }
        />
      </div>

      <form onSubmit={onSubmit} className="space-y-5" noValidate={false}>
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
          {isLogin ? (
            <div className="mt-1.5 flex justify-end">
              <Link
                href="/forgot-password"
                className="text-xs font-medium text-brand-ink hover:underline"
              >
                Forgot password?
              </Link>
            </div>
          ) : null}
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
          {isLogin ? 'Sign in' : 'Continue'}
        </Button>
      </form>

      <p className="mt-6 text-center text-sm text-muted">
        {isLogin ? "Don't have an account? " : 'Already have an account? '}
        <Link
          href={`${isLogin ? '/register' : '/signin'}${authQuery}`}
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
                  void runAndRedirect(() =>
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
