import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from 'crypto';
import {
  GOOGLE_IDENTITY_SCOPES,
  GOOGLE_SIGNIN_SCOPES,
  hasGmailComposeScope,
  isValidSafeReturnPath,
  resolveBrandConfig,
  resolveGoogleOAuthEnv,
  resolveOtpDeliveryMode,
  type AuthSessionState,
  type AuthSessionUser,
  type GmailOAuthTokens,
  type GoogleOAuthEnvResult,
  type SendEmailOtpResponse,
  type VerifyEmailOtpRequest,
  type VerifyEmailOtpResponse,
} from '@jobcraft/shared';
import type { NextResponse } from 'next/server';
import { ensureEnvLoaded } from './env';
import { getSmtpConfig, sendEmailOtpMail } from './mailer';
import {
  clearStoredGmailTokens,
  consumeEmailOtpChallenge,
  consumeStoredGmailOAuthState,
  DEFAULT_WORKSPACE_KEY,
  getEmailOtpChallenge,
  getEmailOtpRateTimestamps,
  getStoredGmailTokens,
  getStoredProfile,
  incrementEmailOtpAttempts,
  recordConsumedGmailOAuthState,
  recordEmailOtpSend,
  saveEmailOtpChallenge,
  saveStoredGmailOAuthState,
  saveStoredGmailTokens,
} from './store';

export const SESSION_COOKIE_NAME = 'jc_session';
export const GUEST_WORKSPACE_COOKIE_NAME = 'jc_guest_ws';
export const OAUTH_STATE_COOKIE_NAME = 'jc_oauth_state';
export const GMAIL_TOKEN_COOKIE_NAME = 'jc_gmail_tok';
export const OTP_CHALLENGE_COOKIE_NAME = 'jc_otp_challenge';

const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
const OAUTH_STATE_TTL_SECONDS = 10 * 60;
const OTP_TTL_SECONDS = 10 * 60;
const OTP_RESEND_COOLDOWN_SECONDS = 30;
const OTP_RATE_WINDOW_MS = 15 * 60 * 1000;
const OTP_MAX_SENDS_PER_WINDOW = 5;
const OTP_MAX_VERIFY_ATTEMPTS = 5;

const GUEST_WORKSPACE_ID_RE = /^[a-f0-9]{32}$/;
let ephemeralDevAuthSecret: string | null = null;

export class GmailApiError extends Error {
  readonly statusCode: number;
  readonly code?: string;
  readonly retryAfterSeconds?: number;
  readonly remainingAttempts?: number;
  readonly missingEnvVars?: string[];
  readonly invalidEnvVars?: string[];
  readonly cookies?: CookieMutation[];

  constructor(
    message: string,
    statusCode = 400,
    code?: string,
    extra?: {
      retryAfterSeconds?: number;
      remainingAttempts?: number;
      missingEnvVars?: string[];
      invalidEnvVars?: string[];
      cookies?: CookieMutation[];
    }
  ) {
    super(message);
    this.name = 'GmailApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.retryAfterSeconds = extra?.retryAfterSeconds;
    this.remainingAttempts = extra?.remainingAttempts;
    this.missingEnvVars = extra?.missingEnvVars;
    this.invalidEnvVars = extra?.invalidEnvVars;
    this.cookies = extra?.cookies;
  }
}

export type GoogleOAuthConfig = GoogleOAuthEnvResult;

interface SignedSessionPayload {
  user: AuthSessionUser;
  workspaceKey: string;
  exp: number;
}

interface SignedOAuthStatePayload {
  state: string;
  returnTo: string;
  flow: 'signin' | 'gmail';
  includeGmail: boolean;
  codeVerifier: string;
  redirectUri?: string;
  createdAt: number;
}

interface EncryptedTokenCookiePayload {
  workspaceKey: string;
  tokens: GmailOAuthTokens;
}

interface SignedOtpChallengePayload {
  challengeId: string;
  email: string;
  salt: string;
  codeHash: string;
  expiresAt: number;
  issuedAt: number;
  attempts: number;
  sentCount: number;
  windowStartedAt: number;
}

interface GoogleTokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  id_token?: string;
  error?: string;
  error_description?: string;
}

interface GoogleUserInfoResponse {
  sub?: string;
  email?: string;
  name?: string;
  picture?: string;
}

export interface CookieMutation {
  name: string;
  value: string;
  maxAge: number;
}

export function getAuthSecret(): string {
  ensureEnvLoaded();
  const explicit =
    process.env.AUTH_SESSION_SECRET?.trim() ||
    process.env.NEXTAUTH_SECRET?.trim();
  if (explicit) return explicit;

  if (
    process.env.NODE_ENV === 'production' ||
    process.env.VERCEL_ENV?.trim().toLowerCase() === 'production'
  ) {
    throw new GmailApiError(
      'AUTH_SESSION_SECRET is required in production. Set a 32+ character random secret.',
      500,
      'AUTH_SESSION_SECRET_MISSING'
    );
  }

  if (!ephemeralDevAuthSecret) {
    ephemeralDevAuthSecret = randomBytes(32).toString('hex');
  }
  return ephemeralDevAuthSecret;
}

export function isValidGuestWorkspaceId(raw?: string): boolean {
  return Boolean(raw && GUEST_WORKSPACE_ID_RE.test(raw.trim()));
}

export function createGuestWorkspaceCookieMutation(): CookieMutation {
  return {
    name: GUEST_WORKSPACE_COOKIE_NAME,
    value: randomBytes(16).toString('hex'),
    maxAge: SESSION_TTL_SECONDS,
  };
}

function getEncryptionKey(): Buffer {
  return createHash('sha256').update(`jc-enc:${getAuthSecret()}`).digest();
}

function signPayload(payload: unknown): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = createHmac('sha256', getAuthSecret()).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifySignedPayload<T>(token?: string): T | null {
  if (!token) return null;
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!body || !sig) return null;

  const expected = createHmac('sha256', getAuthSecret()).update(body).digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    return JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as T;
  } catch {
    return null;
  }
}

export function encryptJsonPayload(payload: unknown): string {
  const key = getEncryptionKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

function decryptJsonPayload<T>(token?: string): T | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [ivRaw, tagRaw, dataRaw] = parts;
  if (!ivRaw || !tagRaw || !dataRaw) return null;

  try {
    const key = getEncryptionKey();
    const decipher = createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(ivRaw, 'base64url')
    );
    decipher.setAuthTag(Buffer.from(tagRaw, 'base64url'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataRaw, 'base64url')),
      decipher.final(),
    ]);
    return JSON.parse(decrypted.toString('utf8')) as T;
  } catch {
    return null;
  }
}

export function encryptTokenPayload(payload: EncryptedTokenCookiePayload): string {
  return encryptJsonPayload(payload);
}

function decryptTokenPayload(token?: string): EncryptedTokenCookiePayload | null {
  return decryptJsonPayload<EncryptedTokenCookiePayload>(token);
}

export function parseRequestCookies(req: Request): Record<string, string> {
  const header = req.headers.get('cookie');
  if (!header) return {};
  const cookies: Record<string, string> = {};
  for (const part of header.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const rawVal = part.slice(eqIdx + 1).trim();
    if (!key) continue;
    try {
      cookies[key] = decodeURIComponent(rawVal);
    } catch {
      cookies[key] = rawVal;
    }
  }
  return cookies;
}

export function getRequestOrigin(req: Request): string {
  const fwdHost = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  const fwdProto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
  if (fwdHost) {
    const scheme = fwdProto === 'http' || fwdProto === 'https' ? fwdProto : 'https';
    return `${scheme}://${fwdHost}`;
  }
  try {
    return new URL(req.url).origin;
  } catch {
    return process.env.APP_URL?.trim()?.replace(/\/$/, '') || 'http://localhost:3000';
  }
}

export function isHttpsOrigin(origin: string): boolean {
  return origin.toLowerCase().startsWith('https://');
}

export function isLocalHostOrigin(origin: string): boolean {
  try {
    const { hostname } = new URL(origin);
    const clean = hostname.toLowerCase().replace(/^\[|\]$/g, '');
    return clean === 'localhost' || clean === '127.0.0.1' || clean === '::1';
  } catch {
    return false;
  }
}

export function applyCookieMutations(
  res: NextResponse,
  origin: string,
  mutations: CookieMutation[]
): void {
  const secure = isHttpsOrigin(origin);
  for (const m of mutations) {
    res.cookies.set(m.name, m.value, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure,
      maxAge: m.maxAge,
    });
  }
}

export function getGoogleOAuthConfig(
  requestOrigin = 'http://localhost:3000'
): GoogleOAuthConfig {
  ensureEnvLoaded();
  return resolveGoogleOAuthEnv(process.env, {
    defaultRedirectUri: `${requestOrigin.replace(/\/$/, '')}/api/auth/google/callback`,
  });
}

export function buildFrontendRedirectUrl(
  returnPath: string,
  params: Record<string, string>,
  requestOrigin = 'http://localhost:3000'
): string {
  const baseOrigin =
    process.env.FRONTEND_URL?.trim()?.replace(/\/$/, '') ||
    requestOrigin.replace(/\/$/, '');
  const target = new URL(isValidSafeReturnPath(returnPath), baseOrigin);
  for (const [key, value] of Object.entries(params)) {
    if (value) target.searchParams.set(key, value);
  }
  return target.toString();
}

export interface ResolvedSessionContext {
  workspaceKey: string;
  auth: AuthSessionState;
  gmailTokens: GmailOAuthTokens | null;
}

export function resolveRequestSession(req: Request): ResolvedSessionContext {
  ensureEnvLoaded();
  const origin = getRequestOrigin(req);
  const cfg = getGoogleOAuthConfig(origin);
  const smtpCfg = getSmtpConfig();
  const otpDeliveryMode = resolveOtpDeliveryMode(process.env, {
    smtpConfigured: smtpCfg.smtpConfigured,
    requestOrigin: origin,
  });
  const cookies = parseRequestCookies(req);

  const sessionPayload = verifySignedPayload<SignedSessionPayload>(
    cookies[SESSION_COOKIE_NAME]
  );
  const validSession =
    sessionPayload && sessionPayload.exp > Date.now() ? sessionPayload : null;

  const headerUserId =
    req.headers.get('x-tenant-user-id')?.trim() ||
    req.headers.get('x-user-id')?.trim();
  const headerTenantId = req.headers.get('x-tenant-id')?.trim();
  const rawGuestId = cookies[GUEST_WORKSPACE_COOKIE_NAME]?.trim();
  const validGuestId = isValidGuestWorkspaceId(rawGuestId) ? rawGuestId : undefined;

  const workspaceKey = validSession
    ? validSession.workspaceKey
    : headerTenantId || headerUserId
      ? `tenant:${headerTenantId || 'default'}:${headerUserId || 'user'}`
      : validGuestId
        ? `guest:${validGuestId}`
        : DEFAULT_WORKSPACE_KEY;

  const cookieTokPayload = decryptTokenPayload(cookies[GMAIL_TOKEN_COOKIE_NAME]);
  const cookieTokens =
    cookieTokPayload && cookieTokPayload.workspaceKey === workspaceKey
      ? cookieTokPayload.tokens
      : null;

  const storedTokens = getStoredGmailTokens(workspaceKey);
  const gmailTokens = storedTokens ?? cookieTokens;

  const legacyRefresh = process.env.GMAIL_REFRESH_TOKEN?.trim();
  const gmailConnected = gmailTokens
    ? Boolean(gmailTokens.accessToken || gmailTokens.refreshToken) &&
      hasGmailComposeScope(gmailTokens.scope)
    : Boolean(cfg.oauthConfigured && legacyRefresh);

  const user: AuthSessionUser | null = validSession
    ? {
        ...validSession.user,
        gmailConnected,
        gmailScope: gmailTokens?.scope ?? validSession.user.gmailScope,
      }
    : null;

  return {
    workspaceKey,
    gmailTokens,
    auth: {
      mode: validSession ? validSession.user.provider : 'unauthenticated',
      authenticated: Boolean(validSession),
      oauthConfigured: cfg.oauthConfigured,
      emailOtpEnabled: otpDeliveryMode !== 'unconfigured',
      smtpConfigured: smtpCfg.smtpConfigured,
      otpDeliveryMode,
      gmailConnected,
      user,
      redirectUri: cfg.redirectUri,
      missingEnvVars: cfg.missingEnvVars.length > 0 ? cfg.missingEnvVars : undefined,
      invalidEnvVars: cfg.invalidEnvVars.length > 0 ? cfg.invalidEnvVars : undefined,
      missingSmtpEnvVars:
        smtpCfg.missingEnvVars.length > 0 ? smtpCfg.missingEnvVars : undefined,
      invalidSmtpEnvVars:
        smtpCfg.invalidEnvVars.length > 0 ? smtpCfg.invalidEnvVars : undefined,
    },
  };
}

function formatOAuthConfigError(cfg: GoogleOAuthConfig): string {
  const details = [
    cfg.missingEnvVars.length > 0
      ? `missing: ${cfg.missingEnvVars.join(', ')}`
      : '',
    cfg.invalidEnvVars.length > 0
      ? `invalid: ${cfg.invalidEnvVars.join(', ')}`
      : '',
  ]
    .filter(Boolean)
    .join('; ');
  return `Google OAuth is not configured (${details}). Configure GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET or sign in with Email OTP.`;
}

export function createGoogleAuthStart(options: {
  returnTo?: string;
  includeGmail?: boolean;
  flow?: 'signin' | 'gmail';
  requestOrigin?: string;
}): {
  url: string;
  state: string;
  cookies: CookieMutation[];
} {
  ensureEnvLoaded();
  const origin = options.requestOrigin || 'http://localhost:3000';
  const cfg = getGoogleOAuthConfig(origin);
  if (!cfg.oauthConfigured) {
    throw new GmailApiError(
      formatOAuthConfigError(cfg),
      503,
      'GOOGLE_OAUTH_NOT_CONFIGURED',
      {
        missingEnvVars:
          cfg.missingEnvVars.length > 0 ? cfg.missingEnvVars : undefined,
        invalidEnvVars:
          cfg.invalidEnvVars.length > 0 ? cfg.invalidEnvVars : undefined,
      }
    );
  }

  const state = randomBytes(24).toString('hex');
  const codeVerifier = randomBytes(32).toString('base64url');
  const codeChallenge = createHash('sha256')
    .update(codeVerifier)
    .digest('base64url');
  const safeReturnTo = isValidSafeReturnPath(options.returnTo);
  const includeGmail = options.includeGmail ?? true;
  const flow = options.flow ?? 'signin';

  saveStoredGmailOAuthState(state, safeReturnTo, flow, includeGmail);

  const stateToken = encryptJsonPayload({
    state,
    returnTo: safeReturnTo,
    flow,
    includeGmail,
    codeVerifier,
    redirectUri: cfg.redirectUri,
    createdAt: Date.now(),
  } satisfies SignedOAuthStatePayload);

  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.searchParams.set('client_id', cfg.clientId);
  url.searchParams.set('redirect_uri', cfg.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set(
    'scope',
    includeGmail ? GOOGLE_SIGNIN_SCOPES : GOOGLE_IDENTITY_SCOPES
  );
  url.searchParams.set('access_type', 'offline');
  url.searchParams.set('prompt', 'consent');
  url.searchParams.set('include_granted_scopes', 'true');
  url.searchParams.set('code_challenge', codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('state', state);

  return {
    url: url.toString(),
    state,
    cookies: [
      {
        name: OAUTH_STATE_COOKIE_NAME,
        value: stateToken,
        maxAge: OAUTH_STATE_TTL_SECONDS,
      },
    ],
  };
}

function decodeJwtPayload(
  jwt?: string,
  expectedClientId?: string
): (GoogleUserInfoResponse & { iss?: string; aud?: string }) | null {
  if (!jwt) return null;
  const parts = jwt.split('.');
  if (parts.length < 2 || !parts[1]) return null;
  try {
    const claims = JSON.parse(
      Buffer.from(parts[1], 'base64url').toString('utf8')
    ) as GoogleUserInfoResponse & { iss?: string; aud?: string };
    if (
      claims.iss &&
      claims.iss !== 'https://accounts.google.com' &&
      claims.iss !== 'accounts.google.com'
    ) {
      return null;
    }
    if (expectedClientId && claims.aud && claims.aud !== expectedClientId) {
      return null;
    }
    return claims;
  } catch {
    return null;
  }
}

async function fetchGoogleUserProfile(
  accessToken: string,
  idToken?: string,
  expectedClientId?: string
): Promise<GoogleUserInfoResponse | null> {
  try {
    const res = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(5000),
    });
    if (res.ok) {
      return (await res.json()) as GoogleUserInfoResponse;
    }
  } catch {
    // fallback to id_token payload
  }
  return decodeJwtPayload(idToken, expectedClientId);
}

export function buildSessionCookieMutation(
  user: AuthSessionUser,
  workspaceKey: string
): CookieMutation {
  const payload: SignedSessionPayload = {
    user,
    workspaceKey,
    exp: Date.now() + SESSION_TTL_SECONDS * 1000,
  };
  return {
    name: SESSION_COOKIE_NAME,
    value: signPayload(payload),
    maxAge: SESSION_TTL_SECONDS,
  };
}

export function buildTokenCookieMutation(
  workspaceKey: string,
  tokens: GmailOAuthTokens
): CookieMutation {
  return {
    name: GMAIL_TOKEN_COOKIE_NAME,
    value: encryptTokenPayload({ workspaceKey, tokens }),
    maxAge: SESSION_TTL_SECONDS,
  };
}

export async function handleGoogleOAuthCallback(options: {
  req: Request;
  code?: string;
  state?: string;
  oauthError?: string;
  requestOrigin?: string;
  defaultFlow?: 'signin' | 'gmail';
}): Promise<{
  redirectUrl: string;
  cookies: CookieMutation[];
}> {
  ensureEnvLoaded();
  const origin = options.requestOrigin || getRequestOrigin(options.req);
  const flowFallback = options.defaultFlow ?? 'signin';
  const clearStateCookie: CookieMutation = {
    name: OAUTH_STATE_COOKIE_NAME,
    value: '',
    maxAge: 0,
  };

  const cookies = parseRequestCookies(options.req);
  const cookieState = decryptJsonPayload<SignedOAuthStatePayload>(
    cookies[OAUTH_STATE_COOKIE_NAME]
  );
  const validCookieState =
    cookieState &&
    Date.now() - cookieState.createdAt <= OAUTH_STATE_TTL_SECONDS * 1000
      ? cookieState
      : null;

  const fallbackFlow = validCookieState?.flow ?? flowFallback;
  const fallbackErrKey = fallbackFlow === 'gmail' ? 'gmail' : 'auth';
  const fallbackReturnTo =
    validCookieState?.returnTo || (fallbackFlow === 'gmail' ? '/packets' : '/');

  if (options.oauthError) {
    if (options.state) {
      consumeStoredGmailOAuthState(options.state);
    }
    return {
      redirectUrl: buildFrontendRedirectUrl(
        fallbackReturnTo,
        {
          [fallbackErrKey]: 'error',
          reason:
            options.oauthError === 'access_denied'
              ? 'Google authorization was cancelled.'
              : `Google OAuth error: ${options.oauthError}`,
        },
        origin
      ),
      cookies: [clearStateCookie],
    };
  }

  if (!options.code || !options.state) {
    return {
      redirectUrl: buildFrontendRedirectUrl(
        fallbackReturnTo,
        {
          [fallbackErrKey]: 'error',
          reason: 'Missing OAuth authorization code or state.',
        },
        origin
      ),
      cookies: [clearStateCookie],
    };
  }

  const stateMatched =
    validCookieState !== null &&
    (() => {
      const a = Buffer.from(validCookieState.state, 'utf8');
      const b = Buffer.from(options.state, 'utf8');
      return a.length === b.length && timingSafeEqual(a, b);
    })();
  const storeResult = consumeStoredGmailOAuthState(options.state);

  if (!stateMatched || !validCookieState || storeResult.status === 'consumed') {
    return {
      redirectUrl: buildFrontendRedirectUrl(
        fallbackReturnTo,
        {
          [fallbackErrKey]: 'error',
          reason:
            'Invalid, expired, or already-used OAuth session. Please try signing in again.',
        },
        origin
      ),
      cookies: [clearStateCookie],
    };
  }

  if (storeResult.status === 'missing') {
    recordConsumedGmailOAuthState(
      options.state,
      validCookieState.returnTo,
      validCookieState.flow,
      validCookieState.includeGmail
    );
  }

  const consumed = {
    returnTo: validCookieState.returnTo,
    flow: validCookieState.flow,
    includeGmail: validCookieState.includeGmail,
    codeVerifier: validCookieState.codeVerifier,
    redirectUri: validCookieState.redirectUri,
  };
  const activeErrKey = consumed.flow === 'gmail' ? 'gmail' : 'auth';
  const cfg = getGoogleOAuthConfig(origin);
  if (!cfg.oauthConfigured) {
    return {
      redirectUrl: buildFrontendRedirectUrl(
        consumed.returnTo,
        {
          [activeErrKey]: 'error',
          reason: formatOAuthConfigError(cfg),
        },
        origin
      ),
      cookies: [clearStateCookie],
    };
  }

  const tokenRedirectUri = consumed.redirectUri || cfg.redirectUri;
  const tokenParams = new URLSearchParams({
    code: options.code,
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    redirect_uri: tokenRedirectUri,
    grant_type: 'authorization_code',
    code_verifier: consumed.codeVerifier,
  });

  let tokenRes: Response;
  try {
    tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: tokenParams,
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    return {
      redirectUrl: buildFrontendRedirectUrl(
        consumed.returnTo,
        {
          [activeErrKey]: 'error',
          reason:
            'Unable to reach Google OAuth token endpoint. Please try signing in again.',
        },
        origin
      ),
      cookies: [clearStateCookie],
    };
  }

  const tokenData = (await tokenRes.json().catch(() => ({}))) as GoogleTokenResponse;
  if (!tokenRes.ok || !tokenData.access_token) {
    return {
      redirectUrl: buildFrontendRedirectUrl(
        consumed.returnTo,
        {
          [activeErrKey]: 'error',
          reason:
            tokenData.error_description ||
            tokenData.error ||
            `Unable to exchange OAuth code (HTTP ${tokenRes.status}).`,
        },
        origin
      ),
      cookies: [clearStateCookie],
    };
  }

  const userInfo = await fetchGoogleUserProfile(
    tokenData.access_token,
    tokenData.id_token,
    cfg.clientId
  );
  const scopeStr = tokenData.scope?.trim() || '';
  const gmailGranted = hasGmailComposeScope(scopeStr);

  if (consumed.flow === 'gmail' && !gmailGranted) {
    return {
      redirectUrl: buildFrontendRedirectUrl(
        consumed.returnTo,
        {
          gmail: 'error',
          reason:
            'Gmail draft permission (gmail.compose) was not granted. Approve Gmail access to enable 1-click PDF draft creation.',
        },
        origin
      ),
      cookies: [clearStateCookie],
    };
  }

  const currentSession = resolveRequestSession(options.req);
  const sub = userInfo?.sub?.trim();
  const email = userInfo?.email?.trim();
  const preserveSignedInWorkspace =
    consumed.flow === 'gmail' &&
    currentSession.auth.authenticated &&
    Boolean(currentSession.auth.user);

  const workspaceKey = preserveSignedInWorkspace
    ? currentSession.workspaceKey
    : sub
      ? `google:${sub}`
      : email
        ? `google:${email.toLowerCase()}`
        : currentSession.workspaceKey;

  const existingTokens = getStoredGmailTokens(workspaceKey);
  const expiryDate =
    typeof tokenData.expires_in === 'number'
      ? Date.now() + tokenData.expires_in * 1000
      : undefined;

  const tokens: GmailOAuthTokens = {
    accessToken: tokenData.access_token,
    refreshToken: tokenData.refresh_token || existingTokens?.refreshToken,
    expiryDate,
    scope: scopeStr,
    accountEmail: email || existingTokens?.accountEmail,
    connectedAt: new Date().toISOString(),
  };

  if (gmailGranted) {
    saveStoredGmailTokens(tokens, workspaceKey);
  }

  const outCookies: CookieMutation[] = [clearStateCookie];
  if (gmailGranted) {
    outCookies.push(buildTokenCookieMutation(workspaceKey, tokens));
  }

  if (preserveSignedInWorkspace && currentSession.auth.user) {
    outCookies.push(
      buildSessionCookieMutation(
        {
          ...currentSession.auth.user,
          gmailConnected: gmailGranted,
          gmailScope: scopeStr,
        },
        workspaceKey
      )
    );
  } else if (sub || email) {
    const effectiveGmailConnected =
      gmailGranted ||
      Boolean(
        existingTokens &&
          (existingTokens.accessToken || existingTokens.refreshToken) &&
          hasGmailComposeScope(existingTokens.scope)
      );
    const user: AuthSessionUser = {
      id: workspaceKey,
      provider: 'google',
      email,
      name:
        userInfo?.name?.trim() ||
        email?.split('@')[0] ||
        'Google Account',
      avatarUrl: userInfo?.picture?.trim() || undefined,
      gmailConnected: effectiveGmailConnected,
      gmailScope: gmailGranted ? scopeStr : existingTokens?.scope || scopeStr,
      signedInAt: new Date().toISOString(),
    };
    outCookies.push(buildSessionCookieMutation(user, workspaceKey));
  }

  const successParams: Record<string, string> =
    consumed.flow === 'gmail'
      ? { gmail: 'connected' }
      : consumed.includeGmail && !gmailGranted
        ? { auth: 'signed_in', gmail: 'not_granted' }
        : { auth: 'signed_in' };

  return {
    redirectUrl: buildFrontendRedirectUrl(consumed.returnTo, successParams, origin),
    cookies: outCookies,
  };
}

function normalizeEmailAddress(raw?: string): string {
  const email = raw?.trim().toLowerCase() ?? '';
  if (
    !email ||
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)
  ) {
    throw new GmailApiError('Enter a valid email address.', 400, 'INVALID_EMAIL');
  }
  return email;
}

function computeOtpHash(
  challengeId: string,
  email: string,
  salt: string,
  code: string
): string {
  return createHmac('sha256', getAuthSecret())
    .update(`${challengeId}:${email}:${salt}:${code}`)
    .digest('hex');
}

function formatDisplayNameFromEmail(email: string, providedName?: string): string {
  const cleaned = providedName?.replace(/[\r\n\0]+/g, ' ').trim();
  if (cleaned) return cleaned.slice(0, 80);
  const localPart = email.split('@')[0] || 'Account';
  const words = localPart
    .split(/[._-]+/)
    .map((w) => w.trim())
    .filter(Boolean)
    .slice(0, 3);
  if (words.length === 0) return 'Account';
  return words
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ')
    .slice(0, 80);
}

export async function sendEmailOtpChallenge(
  req: Request,
  rawEmail?: string
): Promise<{
  response: SendEmailOtpResponse;
  cookies: CookieMutation[];
}> {
  const origin = getRequestOrigin(req);
  const email = normalizeEmailAddress(rawEmail);
  const now = Date.now();
  const cookies = parseRequestCookies(req);
  const cookieChallenge = verifySignedPayload<SignedOtpChallengePayload>(
    cookies[OTP_CHALLENGE_COOKIE_NAME]
  );
  const cookieSameEmail =
    cookieChallenge && cookieChallenge.email === email ? cookieChallenge : null;

  const storeTimestamps = getEmailOtpRateTimestamps(email, OTP_RATE_WINDOW_MS);
  const lastSentAt = Math.max(
    storeTimestamps[storeTimestamps.length - 1] ?? 0,
    cookieSameEmail?.issuedAt ?? 0
  );

  if (lastSentAt > 0 && now - lastSentAt < OTP_RESEND_COOLDOWN_SECONDS * 1000) {
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((OTP_RESEND_COOLDOWN_SECONDS * 1000 - (now - lastSentAt)) / 1000)
    );
    throw new GmailApiError(
      `Please wait ${retryAfterSeconds}s before requesting another verification code.`,
      429,
      'OTP_RATE_LIMITED',
      { retryAfterSeconds }
    );
  }

  const cookieWindowActive =
    cookieSameEmail && now - cookieSameEmail.windowStartedAt <= OTP_RATE_WINDOW_MS;
  const cookieSentCount = cookieWindowActive ? cookieSameEmail.sentCount : 0;
  const effectiveSendCount = Math.max(storeTimestamps.length, cookieSentCount);

  if (effectiveSendCount >= OTP_MAX_SENDS_PER_WINDOW) {
    const earliestInWindow = Math.min(
      ...(storeTimestamps.length > 0
        ? storeTimestamps
        : [cookieSameEmail?.windowStartedAt ?? now])
    );
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((OTP_RATE_WINDOW_MS - (now - earliestInWindow)) / 1000)
    );
    throw new GmailApiError(
      `Too many verification codes requested for this email. Try again in ${Math.ceil(
        retryAfterSeconds / 60
      )} minute(s).`,
      429,
      'OTP_RATE_LIMITED',
      { retryAfterSeconds }
    );
  }

  const smtpCfg = getSmtpConfig();
  const otpDeliveryMode = resolveOtpDeliveryMode(process.env, {
    smtpConfigured: smtpCfg.smtpConfigured,
    requestOrigin: origin,
  });

  if (otpDeliveryMode === 'unconfigured') {
    const details = [
      smtpCfg.missingEnvVars.length > 0
        ? `missing: ${smtpCfg.missingEnvVars.join(', ')}`
        : '',
      smtpCfg.invalidEnvVars.length > 0
        ? `invalid: ${smtpCfg.invalidEnvVars.join(', ')}`
        : '',
    ]
      .filter(Boolean)
      .join('; ');
    throw new GmailApiError(
      `Email delivery is not configured (${details}). Configure SMTP credentials or use Sign in with Google.`,
      503,
      'SMTP_NOT_CONFIGURED',
      {
        missingEnvVars:
          smtpCfg.missingEnvVars.length > 0
            ? smtpCfg.missingEnvVars
            : undefined,
        invalidEnvVars:
          smtpCfg.invalidEnvVars.length > 0
            ? smtpCfg.invalidEnvVars
            : undefined,
      }
    );
  }

  const code = randomInt(100000, 1000000).toString();
  const challengeId = randomBytes(12).toString('hex');
  const salt = randomBytes(16).toString('hex');
  const codeHash = computeOtpHash(challengeId, email, salt, code);
  const expiresAt = now + OTP_TTL_SECONDS * 1000;
  const windowStartedAt = cookieWindowActive
    ? cookieSameEmail.windowStartedAt
    : storeTimestamps[0] ?? now;
  const sentCount = effectiveSendCount + 1;

  if (otpDeliveryMode === 'smtp') {
    try {
      await sendEmailOtpMail({
        to: email,
        code,
        expiresInMinutes: Math.round(OTP_TTL_SECONDS / 60),
      });
    } catch (error) {
      const mailErr = error as {
        code?: string;
        responseCode?: number;
        command?: string;
        message?: string;
      };
      console.error('[Auth:web] SMTP send failed:', {
        host: smtpCfg.host,
        port: smtpCfg.port,
        secure: smtpCfg.secure,
        code: mailErr?.code,
        responseCode: mailErr?.responseCode,
        command: mailErr?.command,
        message: mailErr?.message,
      });
      throw new GmailApiError(
        'Unable to send verification email via configured SMTP server. Verify SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, and MAIL_FROM.',
        502,
        'SMTP_SEND_FAILED'
      );
    }
  } else {
    const brand = resolveBrandConfig(process.env);
    console.info(
      `[${brand.productName} Auth] Local SMTP fallback — OTP for ${email}: ${code} (expires in ${Math.round(
        OTP_TTL_SECONDS / 60
      )}m)`
    );
  }

  recordEmailOtpSend(email, now, OTP_RATE_WINDOW_MS);
  saveEmailOtpChallenge({
    challengeId,
    email,
    salt,
    codeHash,
    expiresAt,
    issuedAt: now,
    attempts: 0,
    consumed: false,
  });

  const challengeCookiePayload: SignedOtpChallengePayload = {
    challengeId,
    email,
    salt,
    codeHash,
    expiresAt,
    issuedAt: now,
    attempts: 0,
    sentCount,
    windowStartedAt,
  };

  const challengeCookie: CookieMutation = {
    name: OTP_CHALLENGE_COOKIE_NAME,
    value: signPayload(challengeCookiePayload),
    maxAge: OTP_TTL_SECONDS,
  };

  const response: SendEmailOtpResponse = smtpCfg.smtpConfigured
    ? {
        sent: true,
        email,
        delivery: 'smtp',
        expiresInSeconds: OTP_TTL_SECONDS,
        resendAfterSeconds: OTP_RESEND_COOLDOWN_SECONDS,
        message: `Verification code sent to ${email}. Enter the 6-digit code within 10 minutes.`,
      }
    : {
        sent: true,
        email,
        delivery: 'local_fallback',
        expiresInSeconds: OTP_TTL_SECONDS,
        resendAfterSeconds: OTP_RESEND_COOLDOWN_SECONDS,
        devCode: code,
        missingSmtpEnvVars:
          smtpCfg.missingEnvVars.length > 0 ? smtpCfg.missingEnvVars : undefined,
        invalidSmtpEnvVars:
          smtpCfg.invalidEnvVars.length > 0 ? smtpCfg.invalidEnvVars : undefined,
        message:
          smtpCfg.invalidEnvVars.length > 0
            ? `SMTP configuration has invalid env var(s): ${smtpCfg.invalidEnvVars.join(', ')}. Using local preview verification code below.`
            : 'SMTP env vars are not configured on this local server. Use the local verification code below to complete sign-in, or configure SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, and MAIL_FROM for live email delivery.',
      };

  return {
    response,
    cookies: [challengeCookie],
  };
}

export async function verifyEmailOtpChallenge(
  req: Request,
  payload: VerifyEmailOtpRequest
): Promise<{
  response: VerifyEmailOtpResponse;
  cookies: CookieMutation[];
}> {
  const origin = getRequestOrigin(req);
  const email = normalizeEmailAddress(payload.email);
  const code = payload.code?.trim() ?? '';
  if (!/^\d{6}$/.test(code)) {
    throw new GmailApiError(
      'Enter the 6-digit numeric verification code.',
      400,
      'OTP_INVALID_FORMAT'
    );
  }

  const cookies = parseRequestCookies(req);
  const cookieChallenge = verifySignedPayload<SignedOtpChallengePayload>(
    cookies[OTP_CHALLENGE_COOKIE_NAME]
  );
  const cookieMatch =
    cookieChallenge && cookieChallenge.email === email ? cookieChallenge : null;
  const storeMatch = getEmailOtpChallenge(email, cookieMatch?.challengeId);

  const clearChallengeCookie: CookieMutation = {
    name: OTP_CHALLENGE_COOKIE_NAME,
    value: '',
    maxAge: 0,
  };

  if (storeMatch?.consumed) {
    if (storeMatch.consumedReason === 'locked') {
      throw new GmailApiError(
        'Too many incorrect attempts. Request a new verification code.',
        429,
        'OTP_MAX_ATTEMPTS',
        { cookies: [clearChallengeCookie] }
      );
    }
    if (storeMatch.consumedReason === 'expired') {
      throw new GmailApiError(
        'That verification code has expired. Request a new 6-digit code.',
        400,
        'OTP_EXPIRED',
        { cookies: [clearChallengeCookie] }
      );
    }
    throw new GmailApiError(
      'This verification code has already been used or replaced by a newer code. Request a new 6-digit code.',
      400,
      'OTP_ALREADY_USED',
      { cookies: [clearChallengeCookie] }
    );
  }

  const activeChallenge =
    cookieMatch && storeMatch && cookieMatch.challengeId === storeMatch.challengeId
      ? {
          challengeId: storeMatch.challengeId,
          email: storeMatch.email,
          salt: storeMatch.salt,
          codeHash: storeMatch.codeHash,
          expiresAt: storeMatch.expiresAt,
          issuedAt: storeMatch.issuedAt,
          attempts: Math.max(cookieMatch.attempts, storeMatch.attempts),
          sentCount: cookieMatch.sentCount,
          windowStartedAt: cookieMatch.windowStartedAt,
        }
      : storeMatch
        ? {
            challengeId: storeMatch.challengeId,
            email: storeMatch.email,
            salt: storeMatch.salt,
            codeHash: storeMatch.codeHash,
            expiresAt: storeMatch.expiresAt,
            issuedAt: storeMatch.issuedAt,
            attempts: storeMatch.attempts,
            sentCount: cookieMatch?.sentCount ?? 1,
            windowStartedAt: cookieMatch?.windowStartedAt ?? storeMatch.issuedAt,
          }
        : cookieMatch;

  if (!activeChallenge) {
    throw new GmailApiError(
      'No active verification code found for this email. Request a new 6-digit code.',
      400,
      'OTP_INVALID'
    );
  }

  const fallbackEntry = {
    challengeId: activeChallenge.challengeId,
    email,
    salt: activeChallenge.salt,
    codeHash: activeChallenge.codeHash,
    expiresAt: activeChallenge.expiresAt,
    issuedAt: activeChallenge.issuedAt,
    attempts: activeChallenge.attempts,
  };

  const now = Date.now();
  if (now > activeChallenge.expiresAt) {
    consumeEmailOtpChallenge(activeChallenge.challengeId, 'expired', fallbackEntry);
    throw new GmailApiError(
      'That verification code has expired. Request a new 6-digit code.',
      400,
      'OTP_EXPIRED',
      { cookies: [clearChallengeCookie] }
    );
  }

  if (activeChallenge.attempts >= OTP_MAX_VERIFY_ATTEMPTS) {
    consumeEmailOtpChallenge(activeChallenge.challengeId, 'locked', fallbackEntry);
    throw new GmailApiError(
      'Too many incorrect attempts. Request a new verification code.',
      429,
      'OTP_MAX_ATTEMPTS',
      { cookies: [clearChallengeCookie] }
    );
  }

  const expectedHash = computeOtpHash(
    activeChallenge.challengeId,
    email,
    activeChallenge.salt,
    code
  );
  const expectedBuf = Buffer.from(expectedHash, 'hex');
  const actualBuf = Buffer.from(activeChallenge.codeHash, 'hex');
  const matched =
    expectedBuf.length === actualBuf.length &&
    timingSafeEqual(expectedBuf, actualBuf);

  if (!matched) {
    const nextAttempts = activeChallenge.attempts + 1;
    incrementEmailOtpAttempts(activeChallenge.challengeId, fallbackEntry);

    if (nextAttempts >= OTP_MAX_VERIFY_ATTEMPTS) {
      consumeEmailOtpChallenge(activeChallenge.challengeId, 'locked', {
        ...fallbackEntry,
        attempts: nextAttempts,
      });
      throw new GmailApiError(
        'Too many incorrect attempts. Request a new verification code.',
        429,
        'OTP_MAX_ATTEMPTS',
        { cookies: [clearChallengeCookie] }
      );
    }

    const remainingTtl = Math.max(
      1,
      Math.ceil((activeChallenge.expiresAt - now) / 1000)
    );
    const updatedCookiePayload: SignedOtpChallengePayload = {
      challengeId: activeChallenge.challengeId,
      email,
      salt: activeChallenge.salt,
      codeHash: activeChallenge.codeHash,
      expiresAt: activeChallenge.expiresAt,
      issuedAt: activeChallenge.issuedAt,
      attempts: nextAttempts,
      sentCount: activeChallenge.sentCount,
      windowStartedAt: activeChallenge.windowStartedAt,
    };

    const remainingAttempts = OTP_MAX_VERIFY_ATTEMPTS - nextAttempts;
    throw new GmailApiError(
      `Invalid verification code. ${remainingAttempts} attempt(s) remaining.`,
      400,
      'OTP_INVALID',
      {
        remainingAttempts,
        cookies: [
          {
            name: OTP_CHALLENGE_COOKIE_NAME,
            value: signPayload(updatedCookiePayload),
            maxAge: remainingTtl,
          },
        ],
      }
    );
  }

  consumeEmailOtpChallenge(activeChallenge.challengeId, 'used', fallbackEntry);

  const workspaceKey = `email:${email}`;
  const storedTokens = getStoredGmailTokens(workspaceKey);
  const cookieTokPayload = decryptTokenPayload(cookies[GMAIL_TOKEN_COOKIE_NAME]);
  const cookieTokens =
    cookieTokPayload && cookieTokPayload.workspaceKey === workspaceKey
      ? cookieTokPayload.tokens
      : null;
  const gmailTokens = storedTokens ?? cookieTokens;

  const cfg = getGoogleOAuthConfig(origin);
  const smtpCfg = getSmtpConfig();
  const otpDeliveryMode = resolveOtpDeliveryMode(process.env, {
    smtpConfigured: smtpCfg.smtpConfigured,
    requestOrigin: origin,
  });
  const legacyRefresh = process.env.GMAIL_REFRESH_TOKEN?.trim();
  const gmailConnected = gmailTokens
    ? Boolean(gmailTokens.accessToken || gmailTokens.refreshToken) &&
      hasGmailComposeScope(gmailTokens.scope)
    : Boolean(cfg.oauthConfigured && legacyRefresh);

  const storedProfile = getStoredProfile(workspaceKey);
  const user: AuthSessionUser = {
    id: workspaceKey,
    provider: 'email_otp',
    email,
    name: formatDisplayNameFromEmail(
      email,
      payload.name?.trim() || storedProfile?.fullName
    ),
    gmailConnected,
    gmailScope: gmailTokens?.scope,
    signedInAt: new Date().toISOString(),
  };

  const session: AuthSessionState = {
    mode: 'email_otp',
    authenticated: true,
    oauthConfigured: cfg.oauthConfigured,
    emailOtpEnabled: otpDeliveryMode !== 'unconfigured',
    smtpConfigured: smtpCfg.smtpConfigured,
    otpDeliveryMode,
    gmailConnected,
    user,
    redirectUri: cfg.redirectUri,
    missingEnvVars: cfg.missingEnvVars.length > 0 ? cfg.missingEnvVars : undefined,
    invalidEnvVars: cfg.invalidEnvVars.length > 0 ? cfg.invalidEnvVars : undefined,
    missingSmtpEnvVars:
      smtpCfg.missingEnvVars.length > 0 ? smtpCfg.missingEnvVars : undefined,
    invalidSmtpEnvVars:
      smtpCfg.invalidEnvVars.length > 0 ? smtpCfg.invalidEnvVars : undefined,
  };

  return {
    response: {
      authenticated: true,
      session,
    },
    cookies: [buildSessionCookieMutation(user, workspaceKey), clearChallengeCookie],
  };
}

export async function signOutGoogleSession(req: Request): Promise<{
  signedOut: boolean;
  cookies: CookieMutation[];
}> {
  const session = resolveRequestSession(req);
  const revokeToken =
    session.gmailTokens?.refreshToken || session.gmailTokens?.accessToken;
  if (revokeToken) {
    try {
      await fetch('https://oauth2.googleapis.com/revoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: revokeToken }),
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      // best-effort token revocation
    }
  }
  clearStoredGmailTokens(session.workspaceKey);

  return {
    signedOut: true,
    cookies: [
      { name: SESSION_COOKIE_NAME, value: '', maxAge: 0 },
      { name: GMAIL_TOKEN_COOKIE_NAME, value: '', maxAge: 0 },
      { name: OAUTH_STATE_COOKIE_NAME, value: '', maxAge: 0 },
      { name: OTP_CHALLENGE_COOKIE_NAME, value: '', maxAge: 0 },
    ],
  };
}

export const signOutSession = signOutGoogleSession;
