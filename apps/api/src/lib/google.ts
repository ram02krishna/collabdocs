import { createRemoteJWKSet, jwtVerify } from 'jose';
import { AppError } from '@collabdocs/shared';

export interface GoogleProfile {
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string;
  picture?: string;
}

export type VerifyGoogleCredentialFn = (
  credential: string,
  clientId: string,
) => Promise<GoogleProfile>;

const GOOGLE_JWKS = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
const GOOGLE_ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];

export const verifyGoogleCredential: VerifyGoogleCredentialFn = async (credential, clientId) => {
  try {
    const { payload } = await jwtVerify(credential, GOOGLE_JWKS, {
      issuer: GOOGLE_ISSUERS,
      audience: clientId,
    });

    const sub = typeof payload.sub === 'string' ? payload.sub : '';
    const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
    const emailVerified = payload.email_verified === true;
    const rawName = typeof payload.name === 'string' ? payload.name.trim() : '';
    const picture = typeof payload.picture === 'string' ? payload.picture : undefined;

    if (!sub || !email) {
      throw AppError.unauthorized('Invalid Google account token');
    }

    if (!emailVerified) {
      throw AppError.unauthorized('Your Google email address must be verified');
    }

    const name = rawName || email.split('@')[0] || 'CollabDocs User';

    return {
      sub,
      email,
      emailVerified,
      name: name.slice(0, 100),
      picture,
    };
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw AppError.unauthorized('Could not verify Google sign-in token');
  }
};
