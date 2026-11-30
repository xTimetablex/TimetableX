import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AUTH_COOKIE_NAME,
  createAuthSession,
  getAuthCredentials,
  getPublicIdentity,
  readAuthSecret,
  readAuthSession,
} from '../server/authSession';

describe('auth session', () => {
  it('round-trips credentials through an encrypted cookie value', () => {
    const credentials = { school: '123456', user: 'alice', pass: 'secret' };
    const session = createAuthSession(credentials);

    expect(session).not.toContain(credentials.pass);
    expect(readAuthSession(session)).toEqual(credentials);
  });

  it('returns null for tampered session values', () => {
    const session = createAuthSession({ school: '123456', user: 'alice', pass: 'secret' });

    expect(readAuthSession(`${session}tampered`)).toBeNull();
  });

  it('extracts credentials from the HttpOnly session cookie value', () => {
    const credentials = { school: '123456', user: 'alice', pass: 'secret' };
    const session = createAuthSession(credentials);
    const request = new Request('https://example.test/api/stundenplan', {
      headers: { cookie: `other=1; ${AUTH_COOKIE_NAME}=${session}` },
    });

    expect(getAuthCredentials(request)).toEqual(credentials);
    expect(getPublicIdentity(credentials)).toEqual({ school: '123456', user: 'alice' });
  });
});

describe('auth secret', () => {
  afterEach(() => vi.unstubAllEnvs());

  function clearSecrets() {
    vi.stubEnv('TIMETABLEX_AUTH_SECRET', '');
    vi.stubEnv('AUTH_SECRET', '');
    vi.stubEnv('NEXTAUTH_SECRET', '');
  }

  it('has no built-in fallback when no secret is set', () => {
    clearSecrets();

    expect(readAuthSecret()).toBeNull();
    expect(() => createAuthSession({ school: '1', user: 'a', pass: 'b' })).toThrow(/TIMETABLEX_AUTH_SECRET/);
  });

  it('falls back to AUTH_SECRET and NEXTAUTH_SECRET', () => {
    clearSecrets();
    vi.stubEnv('NEXTAUTH_SECRET', 'next');
    expect(readAuthSecret()).toBe('next');

    vi.stubEnv('AUTH_SECRET', 'auth');
    expect(readAuthSecret()).toBe('auth');
  });

  it('cannot read a cookie encrypted with a different secret', () => {
    const session = createAuthSession({ school: '1', user: 'a', pass: 'b' });
    vi.stubEnv('TIMETABLEX_AUTH_SECRET', 'another-secret');

    expect(readAuthSession(session)).toBeNull();
  });
});
