// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { AuthForm } from './AuthForm';
import { ThemeProvider } from './ThemeProvider';

const loginMock = vi.fn(async () => ({ id: 'u1', name: 'Ada', email: 'ada@example.com' }));
const registerMock = vi.fn(async () => ({
  ok: true,
  email: 'ada@example.com',
  requiresOtp: true,
  expiresInSeconds: 600,
  cooldownSeconds: 60,
}));
const verifyRegisterOtpMock = vi.fn(async () => ({
  id: 'u1',
  name: 'Ada',
  email: 'ada@example.com',
}));
const loginWithGoogleMock = vi.fn(async () => ({
  id: 'u1',
  name: 'Ada',
  email: 'ada@example.com',
}));
const replaceMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: replaceMock, push: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('./AuthProvider', () => ({
  useAuth: () => ({
    user: null,
    isLoading: false,
    login: loginMock,
    register: registerMock,
    verifyRegisterOtp: verifyRegisterOtpMock,
    loginWithGoogle: loginWithGoogleMock,
    setUser: vi.fn(),
    logout: vi.fn(),
    refetchUser: vi.fn(),
  }),
}));

describe('AuthForm', () => {
  beforeAll(() => {
    window.matchMedia = ((q: string) => ({
      matches: false,
      media: q,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      onchange: null,
      dispatchEvent: () => false,
    })) as typeof window.matchMedia;
  });

  afterEach(() => {
    cleanup();
    loginMock.mockClear();
    registerMock.mockClear();
    replaceMock.mockClear();
  });

  it('toggles password visibility in login mode without confirm password', () => {
    render(
      <ThemeProvider>
        <AuthForm mode="login" />
      </ThemeProvider>,
    );

    const passwordInput = screen.getByLabelText('Password') as HTMLInputElement;
    expect(passwordInput.type).toBe('password');
    expect(screen.queryByLabelText('Confirm password')).toBeNull();

    const toggle = screen.getByRole('button', { name: 'Show password' });
    fireEvent.click(toggle);
    expect(passwordInput.type).toBe('text');
    expect(screen.getByRole('button', { name: 'Hide password' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Hide password' }));
    expect(passwordInput.type).toBe('password');
  });

  it('renders confirm password with eye toggle and blocks mismatched passwords on register', () => {
    render(
      <ThemeProvider>
        <AuthForm mode="register" />
      </ThemeProvider>,
    );

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Ada Lovelace' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'ada@example.com' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'Password123!' } });

    const confirmInput = screen.getByLabelText('Confirm password') as HTMLInputElement;
    expect(confirmInput.type).toBe('password');
    fireEvent.click(screen.getByRole('button', { name: 'Show confirm password' }));
    expect(confirmInput.type).toBe('text');

    fireEvent.change(confirmInput, { target: { value: 'Different123!' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(screen.getByRole('alert').textContent).toBe('Passwords do not match.');
    expect(registerMock).not.toHaveBeenCalled();

    fireEvent.change(confirmInput, { target: { value: 'Password123!' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(registerMock).toHaveBeenCalledWith({
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      password: 'Password123!',
    });
  });
});
