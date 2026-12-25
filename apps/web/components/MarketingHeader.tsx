'use client';

import {
  ChevronDown,
  LayoutDashboard,
  LogOut,
  Menu as MenuIcon,
  Settings,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import type { ApiUser } from '@/lib/api';
import { SITE } from '@/lib/site';
import { useAuth } from './AuthProvider';
import { ThemeToggle } from './ThemeProvider';
import {
  Avatar,
  LogoMark,
  Menu,
  MenuContent,
  MenuItem,
  MenuLabel,
  MenuSeparator,
  MenuTrigger,
  Skeleton,
} from './ui';

const NAV_ITEMS = [
  { href: '/blog', label: 'Blog' },
  { href: '/changelog', label: 'Changelog' },
  { href: '/contact', label: 'Contact' },
];

function ProfileMenu({
  user,
  onSignOut,
  compact = false,
}: {
  user: ApiUser;
  onSignOut: () => void;
  compact?: boolean;
}) {
  const router = useRouter();
  const displayName = user.name.trim() || user.email;

  return (
    <Menu>
      <MenuTrigger asChild>
        <button
          type="button"
          aria-label={`Account menu for ${displayName}`}
          className="inline-flex h-10 shrink-0 items-center gap-2 rounded-xl border border-line bg-surface px-2.5 text-sm font-semibold transition hover:bg-hover"
        >
          <Avatar name={displayName} size="sm" />
          <span
            className={
              compact
                ? 'hidden max-w-24 truncate sm:inline'
                : 'hidden max-w-24 truncate lg:inline'
            }
          >
            {displayName}
          </span>
          <ChevronDown className="hidden h-4 w-4 text-muted sm:block" aria-hidden />
        </button>
      </MenuTrigger>
      <MenuContent align="end" className="min-w-[250px]">
        <div className="flex items-center gap-3 px-2.5 py-2">
          <Avatar name={displayName} size="md" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{displayName}</p>
            <p className="mt-0.5 truncate text-xs text-muted">{user.email}</p>
          </div>
        </div>
        <MenuSeparator />
        <MenuLabel>Your account</MenuLabel>
        <MenuItem
          icon={<LayoutDashboard className="h-4 w-4" />}
          onSelect={() => router.push('/home')}
        >
          Open workspace
        </MenuItem>
        <MenuItem icon={<Settings className="h-4 w-4" />} onSelect={() => router.push('/settings')}>
          Settings
        </MenuItem>
        <MenuSeparator />
        <MenuItem
          tone="danger"
          icon={<LogOut className="h-4 w-4" />}
          onSelect={() => onSignOut()}
        >
          Sign out
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}

function MobileNavigation({
  user,
  isLoading,
}: {
  user: ApiUser | null;
  isLoading: boolean;
}) {
  const pathname = usePathname();

  return (
    // Keyed by path, so the menu closes after choosing a page.
    <details key={pathname} className="group relative">
      <summary className="flex h-10 w-10 cursor-pointer list-none items-center justify-center rounded-xl border border-line bg-surface text-fg transition hover:bg-hover [&::-webkit-details-marker]:hidden">
        <MenuIcon className="h-5 w-5 group-open:hidden" aria-hidden />
        <X className="hidden h-5 w-5 group-open:block" aria-hidden />
        <span className="sr-only">Toggle navigation menu</span>
      </summary>
      <div className="absolute right-0 top-full z-50 mt-2 w-64 rounded-2xl border border-line bg-surface p-2 shadow-pop">
        <nav aria-label="Mobile navigation" className="grid gap-1">
          {NAV_ITEMS.map(({ href, label }) => (
            <Link
              key={href}
              href={href}
              className="rounded-xl px-3 py-2.5 text-sm font-medium transition hover:bg-hover"
            >
              {label}
            </Link>
          ))}
          <Link
            href="/privacy"
            className="rounded-xl px-3 py-2.5 text-sm font-medium transition hover:bg-hover"
          >
            Privacy policy
          </Link>
          <Link
            href="/terms"
            className="rounded-xl px-3 py-2.5 text-sm font-medium transition hover:bg-hover"
          >
            Terms of service
          </Link>
          {!user && !isLoading ? (
            <Link
              href="/signin"
              className="rounded-xl px-3 py-2.5 text-sm font-medium transition hover:bg-hover"
            >
              Sign in
            </Link>
          ) : null}
        </nav>
        <div className="mt-2 border-t border-line px-2 pt-3">
          <p className="mb-2 text-xs font-semibold text-muted">Appearance</p>
          <ThemeToggle className="w-full" showLabels />
        </div>
      </div>
    </details>
  );
}

export function MarketingHeader() {
  const { user, isLoading, logout } = useAuth();

  return (
    <header className="sticky top-0 z-40 border-b border-line/80 bg-bg/90 backdrop-blur">
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-5 py-3">
        <Link
          href="/"
          className="group flex shrink-0 items-center gap-2.5 rounded-lg text-lg font-bold tracking-tight"
        >
          <LogoMark />
          {SITE.name}
        </Link>

        <nav aria-label="Main navigation" className="hidden items-center gap-1 md:flex">
          {NAV_ITEMS.map(({ href, label }) => (
            <Link
              key={href}
              href={href}
              className="rounded-lg px-3 py-2 text-sm font-medium text-muted transition hover:bg-hover hover:text-fg"
            >
              {label}
            </Link>
          ))}
        </nav>

        <div className="hidden items-center gap-2 md:flex">
          {isLoading ? (
            <Skeleton className="h-10 w-36 rounded-xl" />
          ) : user ? (
            <>
              <Link
                href="/home"
                aria-label="Open workspace"
                className="inline-flex h-10 items-center gap-2 rounded-xl px-3 text-sm font-semibold transition hover:bg-hover"
              >
                <LayoutDashboard className="h-4 w-4" aria-hidden />
                <span className="hidden lg:inline">Open workspace</span>
              </Link>
              <ProfileMenu user={user} onSignOut={() => void logout()} />
            </>
          ) : (
            <>
              <Link
                href="/signin"
                className="rounded-lg px-3 py-2 text-sm font-semibold transition hover:bg-hover"
              >
                Sign in
              </Link>
              <Link
                href="/register"
                className="rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-brand-fg transition hover:brightness-110"
              >
                Get started
              </Link>
            </>
          )}
          <ThemeToggle className="ml-1" />
        </div>

        <div className="ml-auto flex items-center gap-2 md:hidden">
          {isLoading ? (
            <Skeleton className="h-10 w-10 rounded-xl" />
          ) : user ? (
            <ProfileMenu user={user} onSignOut={() => void logout()} compact />
          ) : (
            <Link
              href="/register"
              className="rounded-lg bg-brand px-3.5 py-2 text-sm font-semibold text-brand-fg transition hover:brightness-110"
            >
              Get started
            </Link>
          )}
          <MobileNavigation user={user} isLoading={isLoading} />
        </div>
      </div>
    </header>
  );
}
