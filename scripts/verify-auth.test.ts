import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer, type Socket } from 'node:net';
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  formatAuthEnvStartupSummary,
  GMAIL_COMPOSE_SCOPE,
  GOOGLE_IDENTITY_SCOPES,
  GOOGLE_SIGNIN_SCOPES,
  isLoopbackOrigin,
  resolveAuthSessionSecretStatus,
  resolveGoogleOAuthEnv,
  resolveOtpDeliveryMode,
  resolveSmtpEnv,
} from '@jobcraft/shared';
import {
  createGoogleAuthStart,
  getAuthSecret,
  GmailApiError,
  GUEST_WORKSPACE_COOKIE_NAME,
  handleGoogleOAuthCallback,
  resolveRequestSession,
  sendEmailOtpChallenge,
  signOutGoogleSession,
  verifyEmailOtpChallenge,
  type CookieMutation,
} from '../apps/web/src/lib/server/auth';
import {
  loadMonorepoRootEnv,
  parseEnvContent,
} from '../apps/web/src/lib/server/env';
import {
  getStoredJobs,
  saveEmailOtpChallenge,
  saveStoredJob,
} from '../apps/web/src/lib/server/store';
import {
  AuthService,
  getAuthSecret as getApiAuthSecret,
  OtpAuthException,
} from '../apps/api/src/auth/auth.service';
import { StorageService } from '../apps/api/src/storage/storage.service';

interface StoreDataSnapshotForTest {
  emailOtpRateLimits?: Array<{ email: string; timestamps: number[] }>;
}

const MANAGED_ENV_KEYS = [
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
  'GOOGLE_REDIRECT_URI',
  'GMAIL_CLIENT_ID',
  'GMAIL_CLIENT_SECRET',
  'GMAIL_REFRESH_TOKEN',
  'SMTP_HOST',
  'SMTP_PORT',
  'SMTP_USER',
  'SMTP_PASS',
  'SMTP_SECURE',
  'MAIL_FROM',
  'AUTH_SESSION_SECRET',
  'NEXTAUTH_SECRET',
  'AUTH_OTP_LOCAL_PREVIEW',
  'JOBCRAFT_DISABLE_DOTENV',
  'NODE_ENV',
  'VERCEL',
  'VERCEL_ENV',
  'VERCEL_URL',
  'APP_URL',
  'FRONTEND_URL',
  'CORS_ORIGIN',
  'API_PORT',
  'STORE_FILE_PATH',
  'API_STORE_FILE_PATH',
] as const;

async function withEnv(
  overrides: Record<string, string | undefined>,
  fn: () => Promise<void> | void
): Promise<void> {
  const snapshot = new Map<string, string | undefined>();
  for (const key of new Set([...MANAGED_ENV_KEYS, ...Object.keys(overrides)])) {
    snapshot.set(key, process.env[key]);
    delete process.env[key];
  }
  process.env.JOBCRAFT_DISABLE_DOTENV = '1';
  for (const [key, value] of Object.entries(overrides)) {
    if (value !== undefined) {
      process.env[key] = value;
    }
  }
  try {
    await fn();
  } finally {
    for (const [key, previous] of snapshot.entries()) {
      if (previous === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = previous;
      }
    }
  }
}

function cookieHeaderFromMutations(mutations: CookieMutation[]): string {
  return mutations
    .filter((m) => m.maxAge > 0 && m.value !== '')
    .map((m) => `${m.name}=${encodeURIComponent(m.value)}`)
    .join('; ');
}

function mergeCookies(
  existingHeader: string,
  mutations: CookieMutation[]
): string {
  const map = new Map<string, string>();
  for (const part of existingHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    map.set(part.slice(0, eq).trim(), part.slice(eq + 1).trim());
  }
  for (const m of mutations) {
    if (m.maxAge === 0 || m.value === '') {
      map.delete(m.name);
    } else {
      map.set(m.name, encodeURIComponent(m.value));
    }
  }
  return Array.from(map.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

async function startMockSmtpServer(): Promise<{
  port: number;
  messages: Array<{ mailFrom: string; rcptTo: string[]; data: string }>;
  close: () => Promise<void>;
}> {
  const messages: Array<{ mailFrom: string; rcptTo: string[]; data: string }> = [];

  const server = createServer((socket: Socket) => {
    let buffer = '';
    let inData = false;
    let dataBuffer = '';
    let authStep = 0;
    let currentMsg = { mailFrom: '', rcptTo: [] as string[], data: '' };

    socket.write('220 localhost ESMTP mock\r\n');

    socket.on('data', (chunk: Buffer) => {
      buffer += chunk.toString('utf8');

      while (true) {
        if (inData) {
          const endIdx = buffer.indexOf('\r\n.\r\n');
          if (endIdx === -1) {
            break;
          }
          dataBuffer += buffer.slice(0, endIdx);
          buffer = buffer.slice(endIdx + 5);
          inData = false;
          currentMsg.data = dataBuffer;
          messages.push(currentMsg);
          currentMsg = { mailFrom: '', rcptTo: [], data: '' };
          dataBuffer = '';
          socket.write('250 2.0.0 OK queued\r\n');
          continue;
        }

        const lineEnd = buffer.indexOf('\r\n');
        if (lineEnd === -1) break;
        const line = buffer.slice(0, lineEnd);
        buffer = buffer.slice(lineEnd + 2);
        const upper = line.toUpperCase();

        if (authStep === 1) {
          authStep = 2;
          socket.write('334 UGFzc3dvcmQ6\r\n');
        } else if (authStep === 2) {
          authStep = 0;
          socket.write('235 2.7.0 Authentication successful\r\n');
        } else if (upper.startsWith('EHLO')) {
          socket.write('250-localhost\r\n250 AUTH PLAIN LOGIN\r\n');
        } else if (upper.startsWith('HELO')) {
          socket.write('250 localhost\r\n');
        } else if (upper.startsWith('AUTH PLAIN')) {
          const inlineCreds = line.slice('AUTH PLAIN'.length).trim();
          if (inlineCreds) {
            socket.write('235 2.7.0 Authentication successful\r\n');
          } else {
            authStep = 2;
            socket.write('334 \r\n');
          }
        } else if (upper.startsWith('AUTH LOGIN')) {
          authStep = 1;
          socket.write('334 VXNlcm5hbWU6\r\n');
        } else if (upper.startsWith('MAIL FROM:')) {
          currentMsg.mailFrom = line.slice('MAIL FROM:'.length).trim();
          socket.write('250 2.1.0 Ok\r\n');
        } else if (upper.startsWith('RCPT TO:')) {
          currentMsg.rcptTo.push(line.slice('RCPT TO:'.length).trim());
          socket.write('250 2.1.5 Ok\r\n');
        } else if (upper === 'DATA') {
          inData = true;
          dataBuffer = '';
          socket.write('354 End data with <CR><LF>.<CR><LF>\r\n');
        } else if (upper === 'QUIT') {
          socket.write('221 2.0.0 Bye\r\n');
          socket.end();
        } else {
          socket.write('250 Ok\r\n');
        }
      }
    });
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Mock SMTP server failed to bind port');
  }

  return {
    port: addr.port,
    messages,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

test('shared env validation checks Google OAuth, SMTP, session secret, and OTP delivery modes', () => {
  assert.equal(isLoopbackOrigin('http://localhost:3000'), true);
  assert.equal(isLoopbackOrigin('127.0.0.1:4000'), true);
  assert.equal(isLoopbackOrigin('https://[::1]:3000'), true);
  assert.equal(isLoopbackOrigin('https://jobcraft.example.com'), false);

  const missingOAuth = resolveGoogleOAuthEnv(
    {},
    { defaultRedirectUri: 'http://localhost:3000/api/auth/google/callback' }
  );
  assert.equal(missingOAuth.oauthConfigured, false);
  assert.deepEqual(missingOAuth.missingEnvVars, [
    'GOOGLE_CLIENT_ID',
    'GOOGLE_CLIENT_SECRET',
  ]);
  assert.deepEqual(missingOAuth.invalidEnvVars, []);

  const invalidOAuth = resolveGoogleOAuthEnv(
    {
      GOOGLE_CLIENT_ID: 'client with spaces',
      GOOGLE_CLIENT_SECRET: 'secret-value',
      GOOGLE_REDIRECT_URI: 'ftp://invalid.example.com/callback',
    },
    { defaultRedirectUri: 'http://localhost:3000/api/auth/google/callback' }
  );
  assert.equal(invalidOAuth.oauthConfigured, false);
  assert.deepEqual(invalidOAuth.invalidEnvVars, [
    'GOOGLE_CLIENT_ID',
    'GOOGLE_REDIRECT_URI',
  ]);

  const legacyOAuth = resolveGoogleOAuthEnv(
    {
      GMAIL_CLIENT_ID: 'legacy-client-id',
      GMAIL_CLIENT_SECRET: 'legacy-client-secret',
    },
    { defaultRedirectUri: 'http://localhost:3000/api/auth/google/callback' }
  );
  assert.equal(legacyOAuth.oauthConfigured, true);
  assert.equal(legacyOAuth.redirectUri, 'http://localhost:3000/api/auth/google/callback');

  const missingSmtp = resolveSmtpEnv({});
  assert.equal(missingSmtp.smtpConfigured, false);
  assert.deepEqual(missingSmtp.missingEnvVars, [
    'SMTP_HOST',
    'SMTP_PORT',
    'SMTP_USER',
    'SMTP_PASS',
    'MAIL_FROM',
  ]);

  const invalidSmtp = resolveSmtpEnv({
    SMTP_HOST: 'https://smtp.example.com',
    SMTP_PORT: '587abc',
    SMTP_USER: 'user',
    SMTP_PASS: 'pass\nline',
    MAIL_FROM: 'not-an-email',
    SMTP_SECURE: 'maybe',
  });
  assert.equal(invalidSmtp.smtpConfigured, false);
  assert.deepEqual(invalidSmtp.invalidEnvVars, [
    'SMTP_HOST',
    'SMTP_PORT',
    'SMTP_SECURE',
    'SMTP_PASS',
    'MAIL_FROM',
  ]);

  const validTlsSmtp = resolveSmtpEnv({
    SMTP_HOST: 'smtp.example.test',
    SMTP_PORT: '465',
    SMTP_USER: 'mailer',
    SMTP_PASS: 'app-password',
    MAIL_FROM: 'JobCraft ATS <no-reply@example.test>',
  });
  assert.equal(validTlsSmtp.smtpConfigured, true);
  assert.equal(validTlsSmtp.secure, true);

  const hostWithPort = resolveSmtpEnv({
    SMTP_HOST: 'smtp.example.test:587',
    SMTP_PORT: '587',
    SMTP_USER: 'mailer',
    SMTP_PASS: 'app-password',
    MAIL_FROM: '<no-reply@example.test>',
  });
  assert.equal(hostWithPort.smtpConfigured, false);
  assert.deepEqual(hostWithPort.invalidEnvVars, ['SMTP_HOST']);

  const bareAngleFrom = resolveSmtpEnv({
    SMTP_HOST: 'smtp.example.test',
    SMTP_PORT: '587',
    SMTP_USER: 'mailer',
    SMTP_PASS: 'app-password',
    MAIL_FROM: '<no-reply@example.test>',
  });
  assert.equal(bareAngleFrom.smtpConfigured, true);

  assert.equal(
    resolveOtpDeliveryMode(
      { NODE_ENV: 'development' },
      { smtpConfigured: false, requestOrigin: 'http://localhost:3000' }
    ),
    'local_preview'
  );
  assert.equal(
    resolveOtpDeliveryMode(
      {
        NODE_ENV: 'production',
        VERCEL_ENV: 'production',
        AUTH_OTP_LOCAL_PREVIEW: 'true',
      },
      { smtpConfigured: false, requestOrigin: 'http://localhost:3000' }
    ),
    'unconfigured'
  );
  assert.equal(
    resolveOtpDeliveryMode(
      {
        NODE_ENV: 'production',
        APP_URL: 'https://jobcraft.example.com',
      },
      { smtpConfigured: false, requestOrigin: 'http://localhost:3000' }
    ),
    'unconfigured'
  );
  assert.equal(
    resolveOtpDeliveryMode(
      { NODE_ENV: 'production' },
      { smtpConfigured: false, requestOrigin: 'http://localhost:3000' }
    ),
    'local_preview'
  );
  assert.equal(
    resolveOtpDeliveryMode(
      { VERCEL_ENV: 'production' },
      { smtpConfigured: true, requestOrigin: 'https://jobcraft.example.com' }
    ),
    'smtp'
  );

  const devSecret = resolveAuthSessionSecretStatus({});
  assert.equal(devSecret.configured, false);
  assert.equal(devSecret.source, 'dev_fallback');

  const shortSecret = resolveAuthSessionSecretStatus({
    AUTH_SESSION_SECRET: 'short',
  });
  assert.equal(shortSecret.configured, true);
  assert.ok(shortSecret.weakWarning);

  const summary = formatAuthEnvStartupSummary(
    { GOOGLE_CLIENT_SECRET: 'super-secret-value-never-printed' },
    {
      runtime: 'api',
      defaultRedirectUri: 'http://localhost:4000/api/auth/google/callback',
    }
  );
  assert.equal(summary.length, 3);
  assert.equal(
    summary.some((line) => line.includes('super-secret-value-never-printed')),
    false
  );
});

test('monorepo env parser & precedence loader avoids shadowing and preserves process.env', async () => {
  const parsed = parseEnvContent(`
# comment line
export FOO="hello\\nworld"
BAR='single quoted # keep'
BAZ=plain_val # inline comment
EMPTY=
`);
  assert.equal(parsed.FOO, 'hello\nworld');
  assert.equal(parsed.BAR, 'single quoted # keep');
  assert.equal(parsed.BAZ, 'plain_val');
  assert.equal(parsed.EMPTY, '');

  const dir = mkdtempSync(join(tmpdir(), 'jobcraft-env-test-'));
  try {
    const webDir = join(dir, 'apps', 'web');
    mkdirSync(webDir, { recursive: true });
    writeFileSync(join(dir, 'pnpm-workspace.yaml'), 'packages:\n  - apps/*\n');
    writeFileSync(
      join(dir, '.env'),
      'TEST_KEY_A=from_root_env\nTEST_KEY_B=from_root_env\nTEST_KEY_C=\n'
    );
    writeFileSync(
      join(dir, '.env.local'),
      'TEST_KEY_A=from_root_local\nTEST_KEY_C=from_root_local\n'
    );
    writeFileSync(
      join(webDir, '.env'),
      'TEST_KEY_A=from_app_env\nTEST_KEY_D=from_app_env\n'
    );
    writeFileSync(join(webDir, '.env.local'), 'TEST_KEY_D=from_app_local\n');

    await withEnv(
      {
        TEST_KEY_PRESET: 'from_shell',
        TEST_KEY_A: 'from_shell',
      },
      () => {
        loadMonorepoRootEnv(webDir);
        assert.equal(process.env.TEST_KEY_A, 'from_shell');
        assert.equal(process.env.TEST_KEY_B, 'from_root_env');
        assert.equal(process.env.TEST_KEY_C, 'from_root_local');
        assert.equal(process.env.TEST_KEY_D, 'from_app_local');
      }
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Next.js standalone auth handles missing OAuth, PKCE/CSRF guards, OTP lifecycle, prod guard, and real SMTP', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'jobcraft-web-auth-'));
  const storePath = join(dir, 'store.json');

  try {
    // 1. Missing OAuth & local OTP preview status
    await withEnv(
      {
        STORE_FILE_PATH: storePath,
        NODE_ENV: 'development',
      },
      async () => {
        const req = new Request('http://localhost:3000/api/auth/session');
        const session = resolveRequestSession(req);
        assert.equal(session.auth.authenticated, false);
        assert.equal(session.auth.oauthConfigured, false);
        assert.equal(session.auth.smtpConfigured, false);
        assert.equal(session.auth.otpDeliveryMode, 'local_preview');
        assert.deepEqual(session.auth.missingEnvVars, [
          'GOOGLE_CLIENT_ID',
          'GOOGLE_CLIENT_SECRET',
        ]);
        assert.deepEqual(session.auth.missingSmtpEnvVars, [
          'SMTP_HOST',
          'SMTP_PORT',
          'SMTP_USER',
          'SMTP_PASS',
          'MAIL_FROM',
        ]);

        assert.throws(
          () => createGoogleAuthStart({ requestOrigin: 'http://localhost:3000' }),
          (err: unknown) =>
            err instanceof GmailApiError &&
            err.statusCode === 503 &&
            err.code === 'GOOGLE_OAUTH_NOT_CONFIGURED'
        );
      }
    );

    // 2. Configured OAuth URL generation (PKCE S256 + scopes) and Login CSRF protection
    await withEnv(
      {
        STORE_FILE_PATH: storePath,
        GOOGLE_CLIENT_ID: 'test-google-client-id',
        GOOGLE_CLIENT_SECRET: 'test-google-client-secret',
        AUTH_SESSION_SECRET: 'test-session-secret-32-chars-minimum-1234',
      },
      async () => {
        const start = createGoogleAuthStart({
          returnTo: '/packets',
          includeGmail: true,
          flow: 'signin',
          requestOrigin: 'http://localhost:3000',
        });
        const authUrl = new URL(start.url);
        assert.equal(authUrl.origin, 'https://accounts.google.com');
        assert.equal(authUrl.searchParams.get('scope'), GOOGLE_SIGNIN_SCOPES);
        assert.ok(
          authUrl.searchParams.get('scope')?.includes(GMAIL_COMPOSE_SCOPE)
        );
        assert.equal(authUrl.searchParams.get('code_challenge_method'), 'S256');
        assert.ok((authUrl.searchParams.get('code_challenge')?.length ?? 0) >= 43);
        assert.equal(authUrl.searchParams.get('access_type'), 'offline');
        assert.equal(authUrl.searchParams.get('prompt'), 'consent');
        assert.equal(authUrl.searchParams.get('state'), start.state);

        // Missing browser cookie -> CSRF rejection even with valid store state
        const csrfMissing = await handleGoogleOAuthCallback({
          req: new Request(
            `http://localhost:3000/api/auth/google/callback?code=fake&state=${start.state}`
          ),
          code: 'fake',
          state: start.state,
          requestOrigin: 'http://localhost:3000',
        });
        const csrfUrl = new URL(csrfMissing.redirectUrl);
        assert.equal(csrfUrl.searchParams.get('auth'), 'error');
        assert.equal(
          csrfMissing.cookies.some((c) => c.name === 'jc_session' && c.maxAge > 0),
          false
        );

        // Identity-only start + access_denied returns to returnTo cleanly
        const idOnly = createGoogleAuthStart({
          returnTo: '/candidate',
          includeGmail: false,
          flow: 'signin',
          requestOrigin: 'http://localhost:3000',
        });
        assert.equal(
          new URL(idOnly.url).searchParams.get('scope'),
          GOOGLE_IDENTITY_SCOPES
        );
        const deniedRes = await handleGoogleOAuthCallback({
          req: new Request(
            `http://localhost:3000/api/auth/google/callback?error=access_denied&state=${idOnly.state}`,
            {
              headers: {
                cookie: cookieHeaderFromMutations(idOnly.cookies),
              },
            }
          ),
          state: idOnly.state,
          oauthError: 'access_denied',
          requestOrigin: 'http://localhost:3000',
        });
        const deniedUrl = new URL(deniedRes.redirectUrl);
        assert.equal(deniedUrl.pathname, '/candidate');
        assert.equal(deniedUrl.searchParams.get('auth'), 'error');
      }
    );

    // 3. Email OTP local preview lifecycle: hash storage, cooldown, lockout, expired, verify, single-use, superseded
    await withEnv(
      {
        STORE_FILE_PATH: storePath,
        NODE_ENV: 'development',
        AUTH_SESSION_SECRET: 'test-session-secret-32-chars-minimum-1234',
      },
      async () => {
        const email = 'candidate@example.test';
        const send1 = await sendEmailOtpChallenge(
          new Request('http://localhost:3000/api/auth/otp/send', {
            method: 'POST',
          }),
          email
        );
        assert.equal(send1.response.delivery, 'local_fallback');
        assert.match(send1.response.devCode ?? '', /^\d{6}$/);
        assert.equal(send1.response.expiresInSeconds, 600);
        assert.equal(send1.response.resendAfterSeconds, 30);

        const rawStoreText = readFileSync(storePath, 'utf8');
        assert.equal(rawStoreText.includes(send1.response.devCode!), false);

        let cookieHeader = cookieHeaderFromMutations(send1.cookies);

        // Cooldown enforcement (30s)
        await assert.rejects(
          () =>
            sendEmailOtpChallenge(
              new Request('http://localhost:3000/api/auth/otp/send', {
                method: 'POST',
                headers: { cookie: cookieHeader },
              }),
              email
            ),
          (err: unknown) =>
            err instanceof GmailApiError &&
            err.statusCode === 429 &&
            err.code === 'OTP_RATE_LIMITED' &&
            (err.retryAfterSeconds ?? 0) > 0
        );

        // 5 wrong attempts -> lockout even for correct code afterwards
        const wrongCode =
          send1.response.devCode === '000000' ? '111111' : '000000';
        for (let attempt = 1; attempt <= 4; attempt += 1) {
          try {
            await verifyEmailOtpChallenge(
              new Request('http://localhost:3000/api/auth/otp/verify', {
                method: 'POST',
                headers: { cookie: cookieHeader },
              }),
              { email, code: wrongCode }
            );
            assert.fail('Expected invalid OTP attempt to throw');
          } catch (err) {
            assert.ok(err instanceof GmailApiError);
            assert.equal(err.statusCode, 400);
            assert.equal(err.code, 'OTP_INVALID');
            assert.equal(err.remainingAttempts, 5 - attempt);
            cookieHeader = mergeCookies(cookieHeader, err.cookies ?? []);
          }
        }

        await assert.rejects(
          () =>
            verifyEmailOtpChallenge(
              new Request('http://localhost:3000/api/auth/otp/verify', {
                method: 'POST',
                headers: { cookie: cookieHeader },
              }),
              { email, code: wrongCode }
            ),
          (err: unknown) =>
            err instanceof GmailApiError &&
            err.statusCode === 429 &&
            err.code === 'OTP_MAX_ATTEMPTS'
        );

        await assert.rejects(
          () =>
            verifyEmailOtpChallenge(
              new Request('http://localhost:3000/api/auth/otp/verify', {
                method: 'POST',
                headers: { cookie: cookieHeader },
              }),
              { email, code: send1.response.devCode! }
            ),
          (err: unknown) =>
            err instanceof GmailApiError &&
            err.statusCode === 429 &&
            err.code === 'OTP_MAX_ATTEMPTS'
        );

        // Reset cooldown for fresh email to test superseded + single-use + verify + signout
        const email2 = 'second@example.test';
        const firstIssue = await sendEmailOtpChallenge(
          new Request('http://localhost:3000/api/auth/otp/send', {
            method: 'POST',
          }),
          email2
        );
        const staleCookieHeader = cookieHeaderFromMutations(firstIssue.cookies);
        const staleCode = firstIssue.response.devCode!;

        // Age rate-limit timestamp in store to allow re-issuing OTP #2
        const parsedStore = JSON.parse(
          readFileSync(storePath, 'utf8')
        ) as StoreDataSnapshotForTest;
        for (const item of parsedStore.emailOtpRateLimits ?? []) {
          if (item.email === email2) {
            item.timestamps = item.timestamps.map((ts) => ts - 60_000);
          }
        }
        writeFileSync(storePath, JSON.stringify(parsedStore, null, 2), 'utf8');

        const secondIssue = await sendEmailOtpChallenge(
          new Request('http://localhost:3000/api/auth/otp/send', {
            method: 'POST',
          }),
          email2
        );
        const freshCookieHeader = cookieHeaderFromMutations(secondIssue.cookies);
        const freshCode = secondIssue.response.devCode!;

        // Superseded OTP #1 cannot be replayed even with its saved cookie
        await assert.rejects(
          () =>
            verifyEmailOtpChallenge(
              new Request('http://localhost:3000/api/auth/otp/verify', {
                method: 'POST',
                headers: { cookie: staleCookieHeader },
              }),
              { email: email2, code: staleCode }
            ),
          (err: unknown) =>
            err instanceof GmailApiError &&
            err.statusCode === 400 &&
            err.code === 'OTP_ALREADY_USED'
        );

        // Valid OTP #2 succeeds and issues jc_session
        const verified = await verifyEmailOtpChallenge(
          new Request('http://localhost:3000/api/auth/otp/verify', {
            method: 'POST',
            headers: { cookie: freshCookieHeader },
          }),
          { email: email2, code: freshCode, name: 'Test Candidate' }
        );
        assert.equal(verified.response.authenticated, true);
        assert.equal(verified.response.session.mode, 'email_otp');
        assert.equal(verified.response.session.user?.name, 'Test Candidate');

        const sessionCookieHeader = cookieHeaderFromMutations(verified.cookies);
        const resolved = resolveRequestSession(
          new Request('http://localhost:3000/api/auth/session', {
            headers: { cookie: sessionCookieHeader },
          })
        );
        assert.equal(resolved.auth.authenticated, true);
        assert.equal(resolved.auth.user?.email, email2);

        // Single-use replay rejection with saved cookie
        await assert.rejects(
          () =>
            verifyEmailOtpChallenge(
              new Request('http://localhost:3000/api/auth/otp/verify', {
                method: 'POST',
                headers: { cookie: freshCookieHeader },
              }),
              { email: email2, code: freshCode }
            ),
          (err: unknown) =>
            err instanceof GmailApiError &&
            err.statusCode === 400 &&
            err.code === 'OTP_ALREADY_USED'
        );

        // Sign out clears session
        const signedOut = await signOutGoogleSession(
          new Request('http://localhost:3000/api/auth/logout', {
            method: 'POST',
            headers: { cookie: sessionCookieHeader },
          })
        );
        assert.equal(signedOut.signedOut, true);
        const afterLogoutHeader = mergeCookies(
          sessionCookieHeader,
          signedOut.cookies
        );
        assert.equal(
          resolveRequestSession(
            new Request('http://localhost:3000/api/auth/session', {
              headers: { cookie: afterLogoutHeader },
            })
          ).auth.authenticated,
          false
        );

        // Expired challenge rejection
        saveEmailOtpChallenge({
          challengeId: 'expired-challenge-id',
          email: 'expired@example.test',
          salt: 'salt',
          codeHash: 'deadbeef',
          expiresAt: Date.now() - 5000,
          issuedAt: Date.now() - 700_000,
          attempts: 0,
          consumed: false,
        });
        await assert.rejects(
          () =>
            verifyEmailOtpChallenge(
              new Request('http://localhost:3000/api/auth/otp/verify', {
                method: 'POST',
              }),
              { email: 'expired@example.test', code: '123456' }
            ),
          (err: unknown) =>
            err instanceof GmailApiError &&
            err.statusCode === 400 &&
            err.code === 'OTP_EXPIRED'
        );
      }
    );

    // 4. Production guard blocks local preview even with spoofed localhost headers
    await withEnv(
      {
        STORE_FILE_PATH: storePath,
        NODE_ENV: 'production',
        VERCEL_ENV: 'production',
        AUTH_OTP_LOCAL_PREVIEW: 'true',
      },
      async () => {
        const spoofedReq = new Request('http://localhost:3000/api/auth/otp/send', {
          method: 'POST',
          headers: {
            origin: 'http://localhost:3000',
            'x-forwarded-host': 'localhost:3000',
          },
        });
        const session = resolveRequestSession(spoofedReq);
        assert.equal(session.auth.otpDeliveryMode, 'unconfigured');
        assert.equal(session.auth.emailOtpEnabled, false);

        await assert.rejects(
          () => sendEmailOtpChallenge(spoofedReq, 'prod@example.test'),
          (err: unknown) =>
            err instanceof GmailApiError &&
            err.statusCode === 503 &&
            err.code === 'SMTP_NOT_CONFIGURED'
        );
      }
    );

    // 5. Real SMTP delivery path via loopback mock SMTP server
    const smtpServer = await startMockSmtpServer();
    try {
      await withEnv(
        {
          STORE_FILE_PATH: storePath,
          NODE_ENV: 'production',
          VERCEL_ENV: 'production',
          SMTP_HOST: '127.0.0.1',
          SMTP_PORT: String(smtpServer.port),
          SMTP_SECURE: 'false',
          SMTP_USER: 'smtp-test-user',
          SMTP_PASS: 'smtp-test-pass',
          MAIL_FROM: 'JobCraft ATS <no-reply@example.test>',
          AUTH_SESSION_SECRET: 'test-session-secret-32-chars-minimum-1234',
        },
        async () => {
          const sent = await sendEmailOtpChallenge(
            new Request('https://jobcraft.example.com/api/auth/otp/send', {
              method: 'POST',
            }),
            'real-smtp@example.test'
          );
          assert.equal(sent.response.delivery, 'smtp');
          assert.equal(sent.response.devCode, undefined);
          assert.equal(smtpServer.messages.length, 1);
          const msg = smtpServer.messages[0]!;
          assert.ok(msg.rcptTo.some((r) => r.includes('real-smtp@example.test')));
          const match = msg.data.match(/verification code:\s*(\d{6})/i);
          assert.ok(match && match[1]);

          const verified = await verifyEmailOtpChallenge(
            new Request('https://jobcraft.example.com/api/auth/otp/verify', {
              method: 'POST',
              headers: { cookie: cookieHeaderFromMutations(sent.cookies) },
            }),
            { email: 'real-smtp@example.test', code: match[1] }
          );
          assert.equal(verified.response.authenticated, true);
        }
      );
    } finally {
      await smtpServer.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('NestJS AuthService maintains parity for env status, PKCE/CSRF, OTP lifecycle, and prod guard', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'jobcraft-api-auth-'));
  const apiStorePath = join(dir, 'api-store.json');

  try {
    await withEnv(
      {
        API_STORE_FILE_PATH: apiStorePath,
        NODE_ENV: 'development',
        AUTH_SESSION_SECRET: 'api-test-session-secret-32-chars-min',
      },
      async () => {
        const storage = new StorageService();
        const authService = new AuthService(storage);

        const initial = authService.resolveSession({ host: 'localhost:4000' });
        assert.equal(initial.auth.oauthConfigured, false);
        assert.equal(initial.auth.otpDeliveryMode, 'local_preview');
        assert.throws(
          () => authService.createAuthStart({ returnTo: '/' }),
          (err: unknown) =>
            err instanceof OtpAuthException && err.getStatus() === 503
        );

        const otpSent = await authService.sendEmailOtp(
          { host: 'localhost:4000' },
          'api-user@example.test'
        );
        assert.equal(otpSent.response.delivery, 'local_fallback');
        const cookieHdr = cookieHeaderFromMutations(otpSent.cookies);
        const verified = await authService.verifyEmailOtp(
          { host: 'localhost:4000', cookie: cookieHdr },
          {
            email: 'api-user@example.test',
            code: otpSent.response.devCode!,
          }
        );
        assert.equal(verified.response.authenticated, true);

        await assert.rejects(
          () =>
            authService.verifyEmailOtp(
              { host: 'localhost:4000', cookie: cookieHdr },
              {
                email: 'api-user@example.test',
                code: otpSent.response.devCode!,
              }
            ),
          (err: unknown) =>
            err instanceof OtpAuthException && err.getStatus() === 400
        );
      }
    );

    await withEnv(
      {
        API_STORE_FILE_PATH: apiStorePath,
        GOOGLE_CLIENT_ID: 'api-client-id',
        GOOGLE_CLIENT_SECRET: 'api-client-secret',
        AUTH_SESSION_SECRET: 'api-prod-test-session-secret-32-chars',
        NODE_ENV: 'production',
        VERCEL_ENV: 'production',
      },
      async () => {
        const storage = new StorageService();
        const authService = new AuthService(storage);

        const start = authService.createAuthStart({
          returnTo: '/radar',
          includeGmail: true,
        });
        const url = new URL(start.url);
        assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
        assert.ok((url.searchParams.get('code_challenge')?.length ?? 0) >= 43);

        const csrfRes = await authService.handleCallback({
          headers: {},
          code: 'fake-code',
          state: start.state,
        });
        assert.equal(
          new URL(csrfRes.redirectUrl).searchParams.get('auth'),
          'error'
        );

        // Spoofed Origin header with non-local host & VERCEL_ENV=production must fail with 503
        await assert.rejects(
          () =>
            authService.sendEmailOtp(
              {
                host: 'api.example.com',
                origin: 'http://localhost:3000',
              },
              'blocked@example.test'
            ),
          (err: unknown) =>
            err instanceof OtpAuthException && err.getStatus() === 503
        );
      }
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('cross-instance serverless OTP/OAuth replay guards, OAuth network resilience, and NestJS proxy OAuth origin', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'jobcraft-cross-instance-'));
  const storePathA = join(dir, 'instance-a.json');
  const storePathB = join(dir, 'instance-b.json');
  const storePathC = join(dir, 'instance-c.json');
  const storePathD = join(dir, 'instance-d.json');

  try {
    // 1. Cross-instance OTP single-use replay guard
    let issuedCookie = '';
    let issuedCode = '';
    const emailReplay = 'cross-replay@example.test';
    await withEnv(
      {
        STORE_FILE_PATH: storePathA,
        NODE_ENV: 'development',
        AUTH_SESSION_SECRET: 'cross-instance-secret-32-chars-minimum',
      },
      async () => {
        const sent = await sendEmailOtpChallenge(
          new Request('http://localhost:3000/api/auth/otp/send', {
            method: 'POST',
          }),
          emailReplay
        );
        issuedCookie = cookieHeaderFromMutations(sent.cookies);
        issuedCode = sent.response.devCode!;
      }
    );

    await withEnv(
      {
        STORE_FILE_PATH: storePathB,
        NODE_ENV: 'development',
        AUTH_SESSION_SECRET: 'cross-instance-secret-32-chars-minimum',
      },
      async () => {
        const ok = await verifyEmailOtpChallenge(
          new Request('http://localhost:3000/api/auth/otp/verify', {
            method: 'POST',
            headers: { cookie: issuedCookie },
          }),
          { email: emailReplay, code: issuedCode }
        );
        assert.equal(ok.response.authenticated, true);

        await assert.rejects(
          () =>
            verifyEmailOtpChallenge(
              new Request('http://localhost:3000/api/auth/otp/verify', {
                method: 'POST',
                headers: { cookie: issuedCookie },
              }),
              { email: emailReplay, code: issuedCode }
            ),
          (err: unknown) =>
            err instanceof GmailApiError &&
            err.statusCode === 400 &&
            err.code === 'OTP_ALREADY_USED'
        );
      }
    );

    // 2. Cross-instance OTP lockout after 5 wrong attempts on a fresh store
    const emailLock = 'cross-lock@example.test';
    let lockCookie = '';
    let lockCode = '';
    await withEnv(
      {
        STORE_FILE_PATH: storePathA,
        NODE_ENV: 'development',
        AUTH_SESSION_SECRET: 'cross-instance-secret-32-chars-minimum',
      },
      async () => {
        const sent = await sendEmailOtpChallenge(
          new Request('http://localhost:3000/api/auth/otp/send', {
            method: 'POST',
          }),
          emailLock
        );
        lockCookie = cookieHeaderFromMutations(sent.cookies);
        lockCode = sent.response.devCode!;
      }
    );

    await withEnv(
      {
        STORE_FILE_PATH: storePathC,
        NODE_ENV: 'development',
        AUTH_SESSION_SECRET: 'cross-instance-secret-32-chars-minimum',
      },
      async () => {
        const wrongCode = lockCode === '000000' ? '111111' : '000000';
        for (let attempt = 1; attempt <= 4; attempt += 1) {
          try {
            await verifyEmailOtpChallenge(
              new Request('http://localhost:3000/api/auth/otp/verify', {
                method: 'POST',
                headers: { cookie: lockCookie },
              }),
              { email: emailLock, code: wrongCode }
            );
            assert.fail('Expected wrong OTP to fail');
          } catch (err) {
            assert.ok(err instanceof GmailApiError);
            assert.equal(err.code, 'OTP_INVALID');
            lockCookie = mergeCookies(lockCookie, err.cookies ?? []);
          }
        }

        await assert.rejects(
          () =>
            verifyEmailOtpChallenge(
              new Request('http://localhost:3000/api/auth/otp/verify', {
                method: 'POST',
                headers: { cookie: lockCookie },
              }),
              { email: emailLock, code: wrongCode }
            ),
          (err: unknown) =>
            err instanceof GmailApiError &&
            err.statusCode === 429 &&
            err.code === 'OTP_MAX_ATTEMPTS'
        );

        await assert.rejects(
          () =>
            verifyEmailOtpChallenge(
              new Request('http://localhost:3000/api/auth/otp/verify', {
                method: 'POST',
                headers: { cookie: lockCookie },
              }),
              { email: emailLock, code: lockCode }
            ),
          (err: unknown) =>
            err instanceof GmailApiError &&
            err.statusCode === 429 &&
            err.code === 'OTP_MAX_ATTEMPTS'
        );
      }
    );

    // 3. Cross-instance OAuth callback network error resilience + replay block
    let oauthState = '';
    let oauthCookieHeader = '';
    await withEnv(
      {
        STORE_FILE_PATH: storePathA,
        GOOGLE_CLIENT_ID: 'cross-client-id',
        GOOGLE_CLIENT_SECRET: 'cross-client-secret',
        AUTH_SESSION_SECRET: 'cross-instance-secret-32-chars-minimum',
      },
      () => {
        const start = createGoogleAuthStart({
          returnTo: '/packets',
          includeGmail: true,
          flow: 'signin',
          requestOrigin: 'https://jobcraft-ats.vercel.app',
        });
        oauthState = start.state;
        oauthCookieHeader = cookieHeaderFromMutations(start.cookies);
      }
    );

    await withEnv(
      {
        STORE_FILE_PATH: storePathD,
        GOOGLE_CLIENT_ID: 'cross-client-id',
        GOOGLE_CLIENT_SECRET: 'cross-client-secret',
        AUTH_SESSION_SECRET: 'cross-instance-secret-32-chars-minimum',
      },
      async () => {
        const originalFetch = globalThis.fetch;
        let fetchCalls = 0;
        globalThis.fetch = (async () => {
          fetchCalls += 1;
          throw new Error('Simulated upstream timeout');
        }) as typeof fetch;

        try {
          const firstRes = await handleGoogleOAuthCallback({
            req: new Request(
              `https://jobcraft-ats.vercel.app/api/auth/google/callback?code=authcode&state=${oauthState}`,
              { headers: { cookie: oauthCookieHeader } }
            ),
            code: 'authcode',
            state: oauthState,
            requestOrigin: 'https://jobcraft-ats.vercel.app',
          });
          assert.equal(fetchCalls, 1);
          assert.equal(
            new URL(firstRes.redirectUrl).searchParams.get('auth'),
            'error'
          );
          assert.ok(
            firstRes.cookies.some(
              (c) => c.name === 'jc_oauth_state' && c.maxAge === 0
            )
          );

          // Replaying the same state + cookie on instance D must fail before calling fetch
          const replayRes = await handleGoogleOAuthCallback({
            req: new Request(
              `https://jobcraft-ats.vercel.app/api/auth/google/callback?code=authcode&state=${oauthState}`,
              { headers: { cookie: oauthCookieHeader } }
            ),
            code: 'authcode',
            state: oauthState,
            requestOrigin: 'https://jobcraft-ats.vercel.app',
          });
          assert.equal(fetchCalls, 1);
          assert.equal(
            new URL(replayRes.redirectUrl).searchParams.get('auth'),
            'error'
          );
        } finally {
          globalThis.fetch = originalFetch;
        }
      }
    );

        // 4. NestJS proxy header redirectUri derivation
    await withEnv(
      {
        API_STORE_FILE_PATH: join(dir, 'api-proxy-store.json'),
        GOOGLE_CLIENT_ID: 'api-proxy-client',
        GOOGLE_CLIENT_SECRET: 'api-proxy-secret',
      },
      () => {
        const storage = new StorageService();
        const authService = new AuthService(storage);
        const cfg = authService.getOAuthConfig({
          'x-forwarded-host': 'api.example.com',
          'x-forwarded-proto': 'https',
        });
        assert.equal(cfg.oauthConfigured, true);
        assert.equal(
          cfg.redirectUri,
          'https://api.example.com/api/auth/google/callback'
        );
      }
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('session secret fails explicitly in production when unset and guest sessions isolate /tmp workspace files', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'jobcraft-secret-isolation-'));
  const storePath = join(dir, 'store.json');

  try {
    // 1. Production throws explicitly when AUTH_SESSION_SECRET is missing (even if GOOGLE_CLIENT_SECRET exists)
    await withEnv(
      {
        STORE_FILE_PATH: storePath,
        NODE_ENV: 'production',
        VERCEL_ENV: 'production',
        GOOGLE_CLIENT_ID: 'prod-client-id',
        GOOGLE_CLIENT_SECRET: 'prod-client-secret',
      },
      () => {
        assert.throws(
          () => getAuthSecret(),
          (err: unknown) =>
            err instanceof GmailApiError &&
            err.statusCode === 500 &&
            err.code === 'AUTH_SESSION_SECRET_MISSING'
        );
        assert.throws(
          () => createGoogleAuthStart({ requestOrigin: 'https://jobcraft-ats.vercel.app' }),
          (err: unknown) =>
            err instanceof GmailApiError &&
            err.statusCode === 500 &&
            err.code === 'AUTH_SESSION_SECRET_MISSING'
        );
        assert.throws(
          () => getApiAuthSecret(),
          (err: unknown) =>
            err instanceof OtpAuthException && err.getStatus() === 500
        );
      }
    );

    // 2. Non-production generates high-entropy ephemeral secret (never hardcoded literal)
    await withEnv(
      {
        STORE_FILE_PATH: storePath,
        NODE_ENV: 'development',
      },
      () => {
        const webSecret = getAuthSecret();
        const apiSecret = getApiAuthSecret();
        assert.notEqual(webSecret, 'jobcraft-local-dev-session-key');
        assert.notEqual(apiSecret, 'jobcraft-local-dev-session-key');
        assert.ok(webSecret.length >= 32);
        assert.ok(apiSecret.length >= 32);
      }
    );

    // 3. Anonymous guest sessions isolate /tmp workspace files per cookie
    await withEnv(
      {
        STORE_FILE_PATH: storePath,
        NODE_ENV: 'development',
      },
      () => {
        const guestA = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
        const guestB = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

        const sessionA = resolveRequestSession(
          new Request('http://localhost:3000/api/jobs', {
            headers: { cookie: `${GUEST_WORKSPACE_COOKIE_NAME}=${guestA}` },
          })
        );
        const sessionB = resolveRequestSession(
          new Request('http://localhost:3000/api/jobs', {
            headers: { cookie: `${GUEST_WORKSPACE_COOKIE_NAME}=${guestB}` },
          })
        );
        const invalidGuestSession = resolveRequestSession(
          new Request('http://localhost:3000/api/jobs', {
            headers: { cookie: `${GUEST_WORKSPACE_COOKIE_NAME}=../etc/passwd` },
          })
        );

        assert.equal(sessionA.workspaceKey, `guest:${guestA}`);
        assert.equal(sessionB.workspaceKey, `guest:${guestB}`);
        assert.equal(invalidGuestSession.workspaceKey, 'default');

        saveStoredJob(
          {
            id: 'job-guest-a',
            createdAt: new Date().toISOString(),
            platform: 'pasted',
            urlStatus: 'not_provided',
            title: 'Guest A Role',
            company: 'Alpha Corp',
            location: 'Remote',
            workMode: 'remote',
            requiredSkills: ['TypeScript'],
            niceToHaveSkills: [],
            responsibilities: [],
            rawText: 'Guest A TypeScript role description.',
            extractionMode: 'deterministic',
          },
          sessionA.workspaceKey
        );

        assert.equal(getStoredJobs(sessionA.workspaceKey).length, 1);
        assert.equal(getStoredJobs(sessionB.workspaceKey).length, 0);

        const hashA = createHash('sha256')
          .update(sessionA.workspaceKey)
          .digest('hex');
        const isolatedFileA = join(`${storePath}.workspaces`, `${hashA}.json`);
        assert.equal(existsSync(isolatedFileA), true);
      }
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
