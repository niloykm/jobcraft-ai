import type { OtpDeliveryMode } from './types';

export type EnvRecord = Record<string, string | undefined>;

export interface GoogleOAuthEnvResult {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  missingEnvVars: string[];
  invalidEnvVars: string[];
  oauthConfigured: boolean;
}

export interface SmtpEnvResult {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
  missingEnvVars: string[];
  invalidEnvVars: string[];
  smtpConfigured: boolean;
}

export interface AuthSessionSecretStatus {
  configured: boolean;
  source: 'explicit' | 'derived' | 'dev_fallback';
  weakWarning?: string;
}

const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/;
const WHITESPACE_OR_CONTROL_RE = /[\s\u0000-\u001F\u007F]/;
const SIMPLE_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const DISPLAY_EMAIL_RE = /^[^<>]*<\s*[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}\s*>$/;

function defaultProcessEnv(): EnvRecord {
  return (
    (globalThis as { process?: { env?: EnvRecord } }).process?.env ?? {}
  );
}

/**
 * Checks whether a URL, origin, or host[:port] resolves to a loopback address.
 */
export function isLoopbackOrigin(originOrHost?: string): boolean {
  const trimmed = originOrHost?.trim();
  if (!trimmed) return false;
  try {
    const candidate = trimmed.includes('://') ? trimmed : `http://${trimmed}`;
    const { hostname } = new URL(candidate);
    const clean = hostname.toLowerCase().replace(/^\[|\]$/g, '');
    return clean === 'localhost' || clean === '127.0.0.1' || clean === '::1';
  } catch {
    return false;
  }
}

export function resolveGoogleOAuthEnv(
  env: EnvRecord = defaultProcessEnv(),
  options: { defaultRedirectUri: string }
): GoogleOAuthEnvResult {
  const clientId =
    env.GOOGLE_CLIENT_ID?.trim() || env.GMAIL_CLIENT_ID?.trim() || '';
  const clientSecret =
    env.GOOGLE_CLIENT_SECRET?.trim() || env.GMAIL_CLIENT_SECRET?.trim() || '';
  const rawRedirectUri = env.GOOGLE_REDIRECT_URI?.trim() || '';

  const missingEnvVars: string[] = [];
  const invalidEnvVars: string[] = [];

  if (!clientId) {
    missingEnvVars.push('GOOGLE_CLIENT_ID');
  } else if (WHITESPACE_OR_CONTROL_RE.test(clientId)) {
    invalidEnvVars.push('GOOGLE_CLIENT_ID');
  }

  if (!clientSecret) {
    missingEnvVars.push('GOOGLE_CLIENT_SECRET');
  } else if (WHITESPACE_OR_CONTROL_RE.test(clientSecret)) {
    invalidEnvVars.push('GOOGLE_CLIENT_SECRET');
  }

  let redirectUri = options.defaultRedirectUri;
  if (rawRedirectUri) {
    let redirectValid = false;
    if (!WHITESPACE_OR_CONTROL_RE.test(rawRedirectUri)) {
      try {
        const parsed = new URL(rawRedirectUri);
        if (
          (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
          Boolean(parsed.hostname) &&
          !parsed.username &&
          !parsed.password
        ) {
          redirectValid = true;
          redirectUri = rawRedirectUri;
        }
      } catch {
        redirectValid = false;
      }
    }
    if (!redirectValid) {
      invalidEnvVars.push('GOOGLE_REDIRECT_URI');
    }
  }

  return {
    clientId,
    clientSecret,
    redirectUri,
    missingEnvVars,
    invalidEnvVars,
    oauthConfigured: missingEnvVars.length === 0 && invalidEnvVars.length === 0,
  };
}

export function resolveSmtpEnv(
  env: EnvRecord = defaultProcessEnv()
): SmtpEnvResult {
  const host = env.SMTP_HOST?.trim() || '';
  const rawPort = env.SMTP_PORT?.trim() || '';
  const secureRaw = env.SMTP_SECURE?.trim().toLowerCase() || '';
  const user = env.SMTP_USER?.trim() || '';
  const pass = env.SMTP_PASS?.trim() || '';
  const from = env.MAIL_FROM?.trim() || '';

  const missingEnvVars: string[] = [];
  const invalidEnvVars: string[] = [];

  if (!host) {
    missingEnvVars.push('SMTP_HOST');
  } else if (
    host.includes('://') ||
    WHITESPACE_OR_CONTROL_RE.test(host) ||
    (!/^\[.*\]$/.test(host) && /:\d+$/.test(host))
  ) {
    invalidEnvVars.push('SMTP_HOST');
  }

  let port = 587;
  if (rawPort) {
    const parsedPort = /^\d+$/.test(rawPort)
      ? Number.parseInt(rawPort, 10)
      : Number.NaN;
    if (
      Number.isInteger(parsedPort) &&
      parsedPort >= 1 &&
      parsedPort <= 65535
    ) {
      port = parsedPort;
    } else {
      invalidEnvVars.push('SMTP_PORT');
    }
  } else if (!host) {
    missingEnvVars.push('SMTP_PORT');
  }

  let secure = port === 465;
  if (secureRaw) {
    if (secureRaw === 'true') {
      secure = true;
    } else if (secureRaw === 'false') {
      secure = false;
    } else {
      invalidEnvVars.push('SMTP_SECURE');
    }
  }

  if (!user) {
    missingEnvVars.push('SMTP_USER');
  } else if (CONTROL_CHARS_RE.test(user)) {
    invalidEnvVars.push('SMTP_USER');
  }

  if (!pass) {
    missingEnvVars.push('SMTP_PASS');
  } else if (CONTROL_CHARS_RE.test(pass)) {
    invalidEnvVars.push('SMTP_PASS');
  }

  if (!from) {
    missingEnvVars.push('MAIL_FROM');
  } else if (
    CONTROL_CHARS_RE.test(from) ||
    (!SIMPLE_EMAIL_RE.test(from) && !DISPLAY_EMAIL_RE.test(from))
  ) {
    invalidEnvVars.push('MAIL_FROM');
  }

  return {
    host,
    port,
    secure,
    user,
    pass,
    from,
    missingEnvVars,
    invalidEnvVars,
    smtpConfigured: missingEnvVars.length === 0 && invalidEnvVars.length === 0,
  };
}

export function resolveAuthSessionSecretStatus(
  env: EnvRecord = defaultProcessEnv()
): AuthSessionSecretStatus {
  const explicit =
    env.AUTH_SESSION_SECRET?.trim() || env.NEXTAUTH_SECRET?.trim() || '';
  if (explicit) {
    return {
      configured: true,
      source: 'explicit',
      weakWarning:
        explicit.length < 16
          ? 'AUTH_SESSION_SECRET is shorter than 16 characters; configure a 32+ character secret in production.'
          : undefined,
    };
  }

  const derived =
    env.GOOGLE_CLIENT_SECRET?.trim() || env.GMAIL_CLIENT_SECRET?.trim() || '';
  if (derived) {
    return {
      configured: true,
      source: 'derived',
    };
  }

  return {
    configured: false,
    source: 'dev_fallback',
    weakWarning:
      'AUTH_SESSION_SECRET is unset; using local development fallback signing key.',
  };
}

export function resolveOtpDeliveryMode(
  env: EnvRecord = defaultProcessEnv(),
  options: { smtpConfigured: boolean; requestOrigin?: string }
): OtpDeliveryMode {
  if (options.smtpConfigured) {
    return 'smtp';
  }

  const previewFlag = env.AUTH_OTP_LOCAL_PREVIEW?.trim().toLowerCase();
  if (previewFlag === 'false') {
    return 'unconfigured';
  }

  // Never expose plaintext local OTP previews on Vercel production deployments.
  if (env.VERCEL_ENV?.trim().toLowerCase() === 'production') {
    return 'unconfigured';
  }

  if (previewFlag === 'true') {
    return 'local_preview';
  }

  const isDeployedCloud = Boolean(
    env.VERCEL?.trim() ||
      env.RAILWAY_ENVIRONMENT?.trim() ||
      env.RENDER?.trim() ||
      env.FLY_APP_NAME?.trim()
  );

  const configuredOrigins = [
    env.APP_URL?.trim(),
    env.FRONTEND_URL?.trim(),
    env.VERCEL_URL?.trim(),
  ].filter((v): v is string => Boolean(v));

  const hasNonLocalConfiguredOrigin = configuredOrigins.some(
    (origin) => !isLoopbackOrigin(origin)
  );

  if (env.NODE_ENV !== 'production' && !isDeployedCloud) {
    return 'local_preview';
  }

  if (
    !isDeployedCloud &&
    !hasNonLocalConfiguredOrigin &&
    isLoopbackOrigin(options.requestOrigin)
  ) {
    return 'local_preview';
  }

  return 'unconfigured';
}

export function formatAuthEnvStartupSummary(
  env: EnvRecord = defaultProcessEnv(),
  options: { runtime: 'api' | 'web'; defaultRedirectUri: string }
): string[] {
  const oauth = resolveGoogleOAuthEnv(env, {
    defaultRedirectUri: options.defaultRedirectUri,
  });
  const smtp = resolveSmtpEnv(env);
  const otpMode = resolveOtpDeliveryMode(env, {
    smtpConfigured: smtp.smtpConfigured,
    requestOrigin: env.APP_URL?.trim() || options.defaultRedirectUri,
  });
  const secretStatus = resolveAuthSessionSecretStatus(env);
  const tag = options.runtime === 'api' ? '[AuthEnv:api]' : '[AuthEnv:web]';

  const oauthProblems = [
    ...oauth.missingEnvVars.map((v) => `${v}=missing`),
    ...oauth.invalidEnvVars.map((v) => `${v}=invalid`),
  ];
  const smtpProblems = [
    ...smtp.missingEnvVars.map((v) => `${v}=missing`),
    ...smtp.invalidEnvVars.map((v) => `${v}=invalid`),
  ];

  const lines = [
    `${tag} Google OAuth: ${
      oauth.oauthConfigured
        ? `configured (redirectUri=${oauth.redirectUri})`
        : `disabled (${oauthProblems.join(', ')}; expected redirectUri=${oauth.redirectUri})`
    }`,
    `${tag} Email OTP: ${
      otpMode === 'smtp'
        ? `smtp (host=${smtp.host}:${smtp.port}, secure=${smtp.secure})`
        : `${otpMode} (${smtpProblems.join(', ')})`
    }`,
    `${tag} Session Secret: ${secretStatus.source}${
      secretStatus.weakWarning ? ` (${secretStatus.weakWarning})` : ''
    }`,
  ];

  return lines;
}
