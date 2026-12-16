import { UnauthorizedException } from '@nestjs/common';
import { createPublicKey, verify } from 'crypto';

/**
 * Verifies Google / Apple ID tokens (RS256 JWTs) with Node's built-in crypto.
 * Same approach as farmico-website/lib/auth-server.ts.
 */
export type SocialProvider = 'google' | 'apple';

export interface SocialTokenClaims {
  sub: string;
  email?: string;
  emailVerified: boolean;
  name?: string;
}

const JWKS_URL: Record<SocialProvider, string> = {
  google: 'https://www.googleapis.com/oauth2/v3/certs',
  apple: 'https://appleid.apple.com/auth/keys',
};

const ISSUERS: Record<SocialProvider, string[]> = {
  google: ['accounts.google.com', 'https://accounts.google.com'],
  apple: ['https://appleid.apple.com'],
};

const AUDIENCE_ENV: Record<SocialProvider, string> = {
  google: 'GOOGLE_CLIENT_IDS',
  apple: 'APPLE_CLIENT_IDS',
};

type Jwk = { kid: string; [key: string]: unknown };
const jwksCache = new Map<SocialProvider, { keys: Jwk[]; expires: number }>();

/** Client IDs allowed as token audience, from a comma-separated env var. */
export function allowedAudiences(provider: SocialProvider): string[] {
  return (process.env[AUDIENCE_ENV[provider]] || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/** When 'true', Google/Apple logins without a verifiable token are refused. */
export function socialTokenRequired(): boolean {
  return process.env.SOCIAL_LOGIN_REQUIRE_TOKEN === 'true';
}

async function getKeys(provider: SocialProvider, kid: string): Promise<Jwk[]> {
  const cached = jwksCache.get(provider);
  if (cached && cached.expires > Date.now() && cached.keys.some((k) => k.kid === kid)) {
    return cached.keys;
  }
  const res = await fetch(JWKS_URL[provider], {
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`JWKS fetch failed: ${res.status}`);
  const data = (await res.json()) as { keys: Jwk[] };
  jwksCache.set(provider, { keys: data.keys, expires: Date.now() + 3_600_000 });
  return data.keys;
}

export async function verifySocialToken(
  token: string,
  provider: SocialProvider,
): Promise<SocialTokenClaims> {
  const audiences = allowedAudiences(provider);
  const fail = () =>
    new UnauthorizedException(
      `Invalid ${provider === 'google' ? 'Google' : 'Apple'} sign-in token`,
    );

  if (typeof token !== 'string' || token.length > 16_000) throw fail();
  try {
    const parts = token.split('.');
    if (parts.length !== 3) throw new Error('not a JWT');
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString());
    const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString());
    if (header.alg !== 'RS256' || !header.kid) throw new Error('bad header');

    const jwk = (await getKeys(provider, header.kid)).find(
      (k) => k.kid === header.kid,
    );
    if (!jwk) throw new Error('unknown key');
    const ok = verify(
      'RSA-SHA256',
      Buffer.from(`${parts[0]}.${parts[1]}`),
      createPublicKey({ key: jwk as any, format: 'jwk' }),
      Buffer.from(parts[2], 'base64url'),
    );
    if (!ok) throw new Error('bad signature');

    const now = Date.now();
    if (
      !audiences.includes(claims.aud) ||
      !ISSUERS[provider].includes(claims.iss) ||
      !Number.isFinite(claims.exp) ||
      claims.exp * 1000 <= now ||
      (Number.isFinite(claims.iat) && claims.iat * 1000 > now + 60_000) ||
      typeof claims.sub !== 'string' ||
      !claims.sub
    ) {
      throw new Error('claims rejected');
    }

    return {
      sub: claims.sub,
      email:
        typeof claims.email === 'string'
          ? claims.email.toLowerCase().trim()
          : undefined,
      // Google sends a boolean, Apple sometimes the string "true".
      emailVerified:
        claims.email_verified === true || claims.email_verified === 'true',
      name: typeof claims.name === 'string' ? claims.name : undefined,
    };
  } catch (error) {
    console.warn(`${provider} token verification failed:`, error?.message);
    throw fail();
  }
}
