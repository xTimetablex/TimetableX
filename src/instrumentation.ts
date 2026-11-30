import * as Sentry from '@sentry/nextjs';

export async function register() {
  // The app has no edge routes or proxy, so only the Node.js runtime needs Sentry.
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    await import('./sentry.server.config');

    // Fail fast: without the session secret no one could log in. `next build`
    // runs without runtime secrets (the Docker build has none), so skip it there.
    if (process.env.NEXT_PHASE !== 'phase-production-build') {
      const { readAuthSecret, MISSING_AUTH_SECRET_MESSAGE } = await import('./lib/server/authSession');
      if (!readAuthSecret()) {
        console.error(`\n✖ ${MISSING_AUTH_SECRET_MESSAGE}\n`);
        process.exit(1);
      }
    }
  }
}

// Reports errors thrown from Server Components, route handlers and rendering.
export const onRequestError = Sentry.captureRequestError;
