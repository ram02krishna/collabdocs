import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';

export type OtpPurpose = 'register' | 'reset_password';

export const OTP_TTL_MINUTES = 10;
export const OTP_TTL_SECONDS = OTP_TTL_MINUTES * 60;
export const OTP_RESEND_COOLDOWN_SECONDS = 60;
export const OTP_MAX_ATTEMPTS = 5;

export function generateOtpCode(): string {
  return String(randomInt(100_000, 1_000_000));
}

export function hashOtpCode(
  email: string,
  purpose: OtpPurpose,
  code: string,
  secret: string,
): string {
  return createHmac('sha256', secret)
    .update(`${purpose}:${email.trim().toLowerCase()}:${code.trim()}`)
    .digest('hex');
}

export function verifyOtpHash(
  expectedHash: string,
  email: string,
  purpose: OtpPurpose,
  code: string,
  secret: string,
): boolean {
  const actualHash = hashOtpCode(email, purpose, code, secret);
  const expectedBuf = Buffer.from(expectedHash, 'hex');
  const actualBuf = Buffer.from(actualHash, 'hex');
  if (expectedBuf.length !== actualBuf.length) {
    return false;
  }
  return timingSafeEqual(expectedBuf, actualBuf);
}

export function getResendCooldownRemainingSeconds(createdAt: Date, now: number = Date.now()): number {
  const elapsedMs = now - createdAt.getTime();
  const remainingMs = OTP_RESEND_COOLDOWN_SECONDS * 1000 - elapsedMs;
  if (remainingMs <= 0) return 0;
  return Math.ceil(remainingMs / 1000);
}
