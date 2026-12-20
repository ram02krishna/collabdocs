'use client';

import { ArrowLeft, CheckCircle2, KeyRound, MailCheck } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { api, ApiClientError } from '@/lib/api';
import { AuthLayout } from './AuthLayout';
import { OtpInput } from './OtpInput';
import { PasswordInput } from './PasswordInput';
import { Button, Field, Input } from './ui';

type Step = 'email' | 'otp' | 'password' | 'done';

function formatTimer(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function ForgotPasswordForm() {
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [expiresIn, setExpiresIn] = useState(0);
  const [info, setInfo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);

  useEffect(() => {
    if (step !== 'otp' || (cooldown <= 0 && expiresIn <= 0)) return;
    const id = window.setInterval(() => {
      setCooldown((c) => Math.max(0, c - 1));
      setExpiresIn((e) => Math.max(0, e - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [step, cooldown, expiresIn]);

  async function submitEmail(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setSubmitting(true);
    try {
      const normalized = email.trim().toLowerCase();
      const res = await api.forgotPassword({ email: normalized });
      setEmail(normalized);
      setCode('');
      setCooldown(res.cooldownSeconds);
      setExpiresIn(res.expiresInSeconds);
      setStep('otp');
      setInfo('If an account exists for that email, we sent a 6-digit verification code.');
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Could not send reset code. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function resendOtp() {
    if (cooldown > 0 || resending) return;
    setError(null);
    setInfo(null);
    setResending(true);
    try {
      const res = await api.forgotPassword({ email });
      setCooldown(res.cooldownSeconds);
      setExpiresIn(res.expiresInSeconds);
      setCode('');
      setInfo('A new verification code has been sent if your account exists.');
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Could not resend code. Please try again.',
      );
    } finally {
      setResending(false);
    }
  }

  async function submitOtp(e: FormEvent) {
    e.preventDefault();
    if (code.length !== 6) {
      setError('Please enter the 6-digit verification code.');
      return;
    }
    setError(null);
    setInfo(null);
    setSubmitting(true);
    try {
      await api.verifyResetOtp({ email, code });
      setStep('password');
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Invalid verification code.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function submitNewPassword(e: FormEvent) {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await api.resetPassword({ email, code, newPassword });
      setStep('done');
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Could not reset password. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (step === 'done') {
    return (
      <AuthLayout>
        <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-2xl bg-success-soft text-success">
          <CheckCircle2 className="h-5 w-5" />
        </div>
        <h1 className="text-[28px] font-bold leading-tight tracking-tight">Password updated</h1>
        <p className="mt-2 text-[15px] text-muted">
          Your password has been reset successfully. You can now sign in with your new password.
        </p>
        <Link href="/login" className="mt-8 block">
          <Button variant="primary" size="lg" className="w-full">
            Back to sign in
          </Button>
        </Link>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <Link
        href="/login"
        className="mb-5 inline-flex items-center gap-1.5 text-sm font-medium text-muted transition hover:text-fg"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to sign in
      </Link>

      {step === 'email' ? (
        <>
          <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-2xl bg-brand-soft text-brand-ink">
            <KeyRound className="h-5 w-5" />
          </div>
          <h1 className="text-[28px] font-bold leading-tight tracking-tight">Forgot password?</h1>
          <p className="mt-2 text-[15px] text-muted">
            Enter your registered email address and we&apos;ll send you a 6-digit code to reset your
            password.
          </p>

          <form onSubmit={submitEmail} className="mt-7 space-y-5">
            {error ? (
              <div
                role="alert"
                className="rounded-xl bg-danger-soft px-3.5 py-3 text-sm font-medium text-danger ring-1 ring-danger/20"
              >
                {error}
              </div>
            ) : null}

            <Field label="Email" htmlFor="reset-email">
              <Input
                id="reset-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
              />
            </Field>

            <Button type="submit" variant="primary" size="lg" className="w-full" loading={submitting}>
              Send verification code
            </Button>
          </form>
        </>
      ) : null}

      {step === 'otp' ? (
        <>
          <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-2xl bg-brand-soft text-brand-ink">
            <MailCheck className="h-5 w-5" />
          </div>
          <h1 className="text-[28px] font-bold leading-tight tracking-tight">Enter reset code</h1>
          <p className="mt-2 text-[15px] text-muted">
            We sent a 6-digit code to <span className="font-semibold text-fg">{email}</span>.
          </p>

          <form onSubmit={submitOtp} className="mt-7 space-y-5">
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

            <OtpInput value={code} onChange={setCode} disabled={submitting} />

            <div className="flex items-center justify-between text-xs text-muted">
              <span>{expiresIn > 0 ? `Expires in ${formatTimer(expiresIn)}` : 'Code expired'}</span>
              <button
                type="button"
                onClick={() => void resendOtp()}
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
              disabled={code.length !== 6}
            >
              Verify code
            </Button>
          </form>
        </>
      ) : null}

      {step === 'password' ? (
        <>
          <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-2xl bg-brand-soft text-brand-ink">
            <KeyRound className="h-5 w-5" />
          </div>
          <h1 className="text-[28px] font-bold leading-tight tracking-tight">Create new password</h1>
          <p className="mt-2 text-[15px] text-muted">
            Choose a strong password for <span className="font-semibold text-fg">{email}</span>.
          </p>

          <form onSubmit={submitNewPassword} className="mt-7 space-y-5">
            {error ? (
              <div
                role="alert"
                className="rounded-xl bg-danger-soft px-3.5 py-3 text-sm font-medium text-danger ring-1 ring-danger/20"
              >
                {error}
              </div>
            ) : null}

            <Field label="New password" htmlFor="new-password" hint="At least 8 characters.">
              <PasswordInput
                id="new-password"
                fieldLabel="new password"
                required
                minLength={8}
                maxLength={128}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="••••••••"
              />
            </Field>

            <Field label="Confirm new password" htmlFor="confirm-new-password">
              <PasswordInput
                id="confirm-new-password"
                fieldLabel="confirm new password"
                required
                minLength={8}
                maxLength={128}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="••••••••"
              />
            </Field>

            <Button type="submit" variant="primary" size="lg" className="w-full" loading={submitting}>
              Reset password
            </Button>
          </form>
        </>
      ) : null}
    </AuthLayout>
  );
}
