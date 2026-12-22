'use client';

import { ArrowLeft, CheckCircle2, LogOut, Settings, ShieldCheck, Unlink } from 'lucide-react';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { api, ApiClientError } from '@/lib/api';
import { useAuth } from './AuthProvider';
import { GoogleSignInButton } from './GoogleSignInButton';
import { PasswordInput } from './PasswordInput';
import { Avatar, Badge, Button, Field, Input } from './ui';

export function SettingsView() {
  const { user, setUser, refetchUser } = useAuth();

  const [profileName, setProfileName] = useState(user?.name ?? '');
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSuccess, setProfileSuccess] = useState<string | null>(null);

  const [sessionBusy, setSessionBusy] = useState(false);
  const [sessionMessage, setSessionMessage] = useState<string | null>(null);
  const [sessionError, setSessionError] = useState<string | null>(null);

  const [googleBusy, setGoogleBusy] = useState(false);
  const [googleError, setGoogleError] = useState<string | null>(null);
  const [googleSuccess, setGoogleSuccess] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);

  if (!user) return null;

  const hasPassword = user.hasPassword !== false;
  const googleLinked = Boolean(user.googleLinked);
  const profileDirty = profileName.trim().length > 0 && profileName.trim() !== user.name;

  async function handleUpdateProfile(e: FormEvent) {
    e.preventDefault();
    const nextName = profileName.trim();
    if (!nextName) return;
    setProfileError(null);
    setProfileSuccess(null);
    setProfileBusy(true);
    try {
      const res = await api.updateProfile({ name: nextName });
      setUser(res.user);
      setProfileName(res.user.name);
      setProfileSuccess('Your display name has been updated.');
    } catch (err) {
      setProfileError(
        err instanceof ApiClientError ? err.message : 'Could not update profile. Please try again.',
      );
    } finally {
      setProfileBusy(false);
    }
  }

  async function handleRevokeOtherSessions() {
    setSessionError(null);
    setSessionMessage(null);
    setSessionBusy(true);
    try {
      const res = await api.revokeOtherSessions();
      setSessionMessage(
        res.revokedCount > 0
          ? `Signed out ${res.revokedCount} other session${res.revokedCount === 1 ? '' : 's'}.`
          : 'No other active sessions found.',
      );
    } catch (err) {
      setSessionError(
        err instanceof ApiClientError
          ? err.message
          : 'Could not sign out other devices. Please try again.',
      );
    } finally {
      setSessionBusy(false);
    }
  }

  async function handleLinkGoogle(credential: string) {
    setGoogleError(null);
    setGoogleSuccess(null);
    setGoogleBusy(true);
    try {
      const res = await api.linkGoogle({ credential });
      setUser(res.user);
      setGoogleSuccess('Your Google account has been connected.');
    } catch (err) {
      setGoogleError(
        err instanceof ApiClientError
          ? err.message
          : 'Could not connect Google account. Please try again.',
      );
    } finally {
      setGoogleBusy(false);
    }
  }

  async function handleUnlinkGoogle() {
    setGoogleError(null);
    setGoogleSuccess(null);
    setGoogleBusy(true);
    try {
      const res = await api.unlinkGoogle();
      setUser(res.user);
      setGoogleSuccess('Your Google account has been disconnected.');
    } catch (err) {
      setGoogleError(
        err instanceof ApiClientError
          ? err.message
          : 'Could not disconnect Google account. Please try again.',
      );
    } finally {
      setGoogleBusy(false);
    }
  }

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(null);

    if (newPassword !== confirmPassword) {
      setPasswordError('New passwords do not match.');
      return;
    }

    setPasswordBusy(true);
    try {
      const res = await api.changePassword({
        ...(hasPassword ? { currentPassword } : {}),
        newPassword,
      });
      setUser(res.user);
      await refetchUser();
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordSuccess(
        hasPassword
          ? 'Your password has been updated successfully.'
          : 'Password set successfully. You can now sign in with email and password too.',
      );
    } catch (err) {
      setPasswordError(
        err instanceof ApiClientError
          ? err.message
          : 'Could not update password. Please try again.',
      );
    } finally {
      setPasswordBusy(false);
    }
  }

  return (
    <div className="w-full animate-fade-in px-5 py-6 sm:px-8 sm:py-7">
      <div className="mb-6">
        <Link
          href="/home"
          className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-sm font-medium text-muted transition hover:bg-subtle hover:text-fg"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to workspace
        </Link>
      </div>

      <div className="mx-auto w-full max-w-4xl">
        <header className="mb-8 flex items-start gap-3.5 border-b border-line pb-5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-subtle text-muted">
            <Settings className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Account settings</h1>
            <p className="mt-0.5 text-sm text-muted">
              Manage your profile, connected Google account, and password security.
            </p>
          </div>
        </header>

        <div className="space-y-8">
          {/* Profile */}
          <section className="grid gap-4 border-b border-line pb-8 lg:grid-cols-[240px_1fr] lg:gap-8">
            <div>
              <h2 className="text-sm font-semibold">Profile</h2>
              <p className="mt-1 text-xs leading-relaxed text-muted">
                Your basic account identity shown to collaborators across workspaces.
              </p>
            </div>
            <form
              onSubmit={handleUpdateProfile}
              className="space-y-4 rounded-2xl border border-line bg-surface p-5 shadow-card"
            >
              <div className="flex flex-wrap items-center gap-4">
                <Avatar name={user.name} size="lg" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="truncate text-base font-semibold">{user.name}</div>
                    {user.emailVerified ? (
                      <Badge tone="success">
                        <CheckCircle2 className="mr-1 inline h-3 w-3" />
                        Verified
                      </Badge>
                    ) : null}
                  </div>
                  <p className="truncate text-sm text-muted">{user.email}</p>
                </div>
              </div>

              {profileError ? (
                <div
                  role="alert"
                  className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-xs font-medium text-danger ring-1 ring-danger/20"
                >
                  {profileError}
                </div>
              ) : null}
              {profileSuccess ? (
                <div className="rounded-xl bg-success-soft px-3.5 py-2.5 text-xs font-medium text-success ring-1 ring-success/20">
                  {profileSuccess}
                </div>
              ) : null}

              <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:items-end">
                <div className="min-w-0 flex-1">
                  <Field label="Display name" htmlFor="profile-name">
                    <Input
                      id="profile-name"
                      required
                      maxLength={100}
                      value={profileName}
                      onChange={(e) => setProfileName(e.target.value)}
                      placeholder="Your full name"
                    />
                  </Field>
                </div>
                <Button
                  type="submit"
                  variant="primary"
                  size="md"
                  loading={profileBusy}
                  disabled={!profileDirty}
                >
                  Save name
                </Button>
              </div>
            </form>
          </section>

          {/* Connected Accounts */}
          <section className="grid gap-4 border-b border-line pb-8 lg:grid-cols-[240px_1fr] lg:gap-8">
            <div>
              <h2 className="text-sm font-semibold">Connected accounts</h2>
              <p className="mt-1 text-xs leading-relaxed text-muted">
                Link Google to sign in faster without typing your password.
              </p>
            </div>
            <div className="rounded-2xl border border-line bg-surface p-5 shadow-card">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="text-sm font-semibold">Google</div>
                  <p className="mt-0.5 text-xs text-muted">
                    {googleLinked
                      ? 'Your Google account is linked for sign-in.'
                      : 'Connect your Google account for one-click access.'}
                  </p>
                </div>
                <Badge tone={googleLinked ? 'brand' : 'neutral'} className="shrink-0">
                  {googleLinked ? 'Connected' : 'Not connected'}
                </Badge>
              </div>

              {googleError ? (
                <div
                  role="alert"
                  className="mt-4 rounded-xl bg-danger-soft px-3.5 py-2.5 text-xs font-medium text-danger ring-1 ring-danger/20"
                >
                  {googleError}
                </div>
              ) : null}
              {googleSuccess ? (
                <div className="mt-4 rounded-xl bg-success-soft px-3.5 py-2.5 text-xs font-medium text-success ring-1 ring-success/20">
                  {googleSuccess}
                </div>
              ) : null}

              <div className="mt-4">
                {googleLinked ? (
                  <div className="flex flex-col gap-3 rounded-xl border border-line bg-subtle/50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <div className="text-[11px] font-medium uppercase tracking-wide text-faint">
                        Google email
                      </div>
                      <div className="mt-0.5 truncate text-sm font-medium">
                        {user.googleEmail ?? user.email}
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant="danger-ghost"
                      icon={<Unlink className="h-4 w-4" />}
                      loading={googleBusy}
                      disabled={!hasPassword}
                      onClick={() => void handleUnlinkGoogle()}
                    >
                      Disconnect
                    </Button>
                  </div>
                ) : (
                  <GoogleSignInButton
                    text="continue_with"
                    disabled={googleBusy}
                    onCredential={(credential) => void handleLinkGoogle(credential)}
                    onError={(msg) => setGoogleError(msg)}
                  />
                )}

                {googleLinked && !hasPassword ? (
                  <p className="mt-2.5 text-xs text-muted">
                    Set a password below before disconnecting your Google account so you keep access
                    to your account.
                  </p>
                ) : null}
              </div>
            </div>
          </section>

          {/* Password & Security */}
          <section className="grid gap-4 border-b border-line pb-8 lg:grid-cols-[240px_1fr] lg:gap-8">
            <div>
              <div className="flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4 text-brand-ink" />
                <h2 className="text-sm font-semibold">
                  {hasPassword ? 'Password' : 'Set a password'}
                </h2>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-muted">
                {hasPassword
                  ? 'Use a strong, unique password at least 8 characters long.'
                  : 'Add a password if you also want to sign in using your email address.'}
              </p>
            </div>
            <form
              onSubmit={handleChangePassword}
              className="space-y-4 rounded-2xl border border-line bg-surface p-5 shadow-card"
            >
              {passwordError ? (
                <div
                  role="alert"
                  className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-xs font-medium text-danger ring-1 ring-danger/20"
                >
                  {passwordError}
                </div>
              ) : null}
              {passwordSuccess ? (
                <div className="rounded-xl bg-success-soft px-3.5 py-2.5 text-xs font-medium text-success ring-1 ring-success/20">
                  {passwordSuccess}
                </div>
              ) : null}

              {hasPassword ? (
                <Field label="Current password" htmlFor="current-password">
                  <PasswordInput
                    id="current-password"
                    fieldLabel="current password"
                    required
                    maxLength={128}
                    autoComplete="current-password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="••••••••"
                  />
                </Field>
              ) : null}

              <div className="grid gap-4 sm:grid-cols-2">
                <Field
                  label="New password"
                  htmlFor="settings-new-password"
                  hint="At least 8 characters."
                >
                  <PasswordInput
                    id="settings-new-password"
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

                <Field label="Confirm new password" htmlFor="settings-confirm-password">
                  <PasswordInput
                    id="settings-confirm-password"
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
              </div>

              <div className="flex justify-end pt-1">
                <Button type="submit" variant="primary" size="sm" loading={passwordBusy}>
                  {hasPassword ? 'Update password' : 'Set password'}
                </Button>
              </div>
            </form>
          </section>

          {/* Active Sessions */}
          <section className="grid gap-4 lg:grid-cols-[240px_1fr] lg:gap-8">
            <div>
              <h2 className="text-sm font-semibold">Sessions</h2>
              <p className="mt-1 text-xs leading-relaxed text-muted">
                Sign out from other browsers and devices while keeping this session active.
              </p>
            </div>
            <div className="rounded-2xl border border-line bg-surface p-5 shadow-card">
              {sessionError ? (
                <div
                  role="alert"
                  className="mb-4 rounded-xl bg-danger-soft px-3.5 py-2.5 text-xs font-medium text-danger ring-1 ring-danger/20"
                >
                  {sessionError}
                </div>
              ) : null}
              {sessionMessage ? (
                <div className="mb-4 rounded-xl bg-success-soft px-3.5 py-2.5 text-xs font-medium text-success ring-1 ring-success/20">
                  {sessionMessage}
                </div>
              ) : null}
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="text-sm font-semibold">Sign out other devices</div>
                  <p className="mt-0.5 text-xs text-muted">
                    Revokes all other active refresh tokens on your account.
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="danger-ghost"
                  className="self-start sm:self-auto"
                  icon={<LogOut className="h-4 w-4" />}
                  loading={sessionBusy}
                  onClick={() => void handleRevokeOtherSessions()}
                >
                  Sign out others
                </Button>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
