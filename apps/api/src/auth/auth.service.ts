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
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import {
  GOOGLE_IDENTITY_SCOPES,
  GOOGLE_SIGNIN_SCOPES,
  hasGmailComposeScope,
  isValidSafeReturnPath,
  resolveBrandConfig,
  type AuthSessionState,
  type AuthSessionUser,
  type GmailOAuthTokens,
  type SendEmailOtpResponse,
  type VerifyEmailOtpRequest,
  type VerifyEmailOtpResponse,
} from '@jobcraft/shared';
import type { Response } from 'express';
import { DEFAULT_WORKSPACE_KEY, StorageService } from '../storage/storage.service';
import { getSmtpConfig, sendEmailOtpMail } from './mailer';

export const SESSION_COOKIE_NAME = 'jc_session';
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

export class OtpAuthException extends HttpException {
  readonly cookies?: CookieMutation[];
  readonly retryAfterSeconds?: number;

  constructor(
    payload: {
      message: string;
      code: string;
      retryAfterSeconds?: number;
      missingSmtpEnvVars?: string[];
    },
    status: HttpStatus,
    extra?: {
      cookies?: CookieMutation[];
      retryAfterSeconds?: number;
    }
  ) {
    super(payload, status);
    this.cookies = extra?.cookies;
    this.retryAfterSeconds = extra?.retryAfterSeconds;
  }
}

export interface CookieMutation {
  name: string;
  value: string;
  maxAge: number;
}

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

export function getAuthSecret(): string {
  const explicit =
    process.env.AUTH_SESSION_SECRET?.trim() ||
    process.env.NEXTAUTH_SECRET?.trim();
  if (explicit) return explicit;

  const clientSecret =
    process.env.GOOGLE_CLIENT_SECRET?.trim() ||
    process.env.GMAIL_CLIENT_SECRET?.trim();
  if (clientSecret) {
    return createHash('sha256').update(`jc-session:${clientSecret}`).digest('hex');
  }

  return 'jobcraft-local-dev-session-key';
}

function isLocalHostOrigin(originOrHost?: string): boolean {
  if (!originOrHost) return false;
  try {
    const urlStr = originOrHost.includes('://')
      ? originOrHost
      : `http://${originOrHost}`;
    const { hostname } = new URL(urlStr);
    const clean = hostname.toLowerCase().replace(/^\[|\]$/g, '');
    return clean === 'localhost' || clean === '127.0.0.1' || clean === '::1';
  } catch {
    return false;
  }
}

function normalizeEmailAddress(raw?: string): string {
  const email = raw?.trim().toLowerCase() ?? '';
  if (
    !email ||
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)
  ) {
    throw new OtpAuthException(
      { message: 'Enter a valid email address.', code: 'INVALID_EMAIL' },
      HttpStatus.BAD_REQUEST
    );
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

export function parseHeaderCookies(
  headers: Record<string, string | string[] | undefined>
): Record<string, string> {
  const rawCookie = headers['cookie'];
  const header = Array.isArray(rawCookie) ? rawCookie[0] : rawCookie;
  if (!header) return {};
  const cookies: Record<string, string> = {};
  for (const part of header.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (!key) continue;
    try {
      cookies[key] = decodeURIComponent(val);
    } catch {
      cookies[key] = val;
    }
  }
  return cookies;
}

export function verifySignedPayload<T>(token?: string): T | null {
  if (!token) return null;
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!body || !sig) return null;

  const expected = createHmac('sha256', getAuthSecret())
    .update(body)
    .digest('base64url');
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

function signPayload(payload: unknown): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = createHmac('sha256', getAuthSecret())
    .update(body)
    .digest('base64url');
  return `${body}.${sig}`;
}

function getEncryptionKey(): Buffer {
  return createHash('sha256').update(`jc-enc:${getAuthSecret()}`).digest();
}

export function encryptTokenPayload(
  payload: EncryptedTokenCookiePayload
): string {
  const key = getEncryptionKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([
    cipher.update(Buffer.from(JSON.stringify(payload), 'utf8')),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptTokenPayload(
  token?: string
): EncryptedTokenCookiePayload | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [ivRaw, tagRaw, dataRaw] = parts;
  if (!ivRaw || !tagRaw || !dataRaw) return null;

  try {
    const decipher = createDecipheriv(
      'aes-256-gcm',
      getEncryptionKey(),
      Buffer.from(ivRaw, 'base64url')
    );
    decipher.setAuthTag(Buffer.from(tagRaw, 'base64url'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataRaw, 'base64url')),
      decipher.final(),
    ]);
    return JSON.parse(decrypted.toString('utf8')) as EncryptedTokenCookiePayload;
  } catch {
    return null;
  }
}

export function readSessionFromHeaders(
  headers: Record<string, string | string[] | undefined>
): {
  workspaceKey: string;
  user: AuthSessionUser | null;
  cookieTokens: GmailOAuthTokens | null;
} {
  const cookies = parseHeaderCookies(headers);
  const session = verifySignedPayload<SignedSessionPayload>(
    cookies[SESSION_COOKIE_NAME]
  );
  const validSession =
    session && session.exp > Date.now() ? session : null;

  const readHeader = (name: string) => {
    const val = headers[name.toLowerCase()] ?? headers[name];
    return Array.isArray(val) ? val[0]?.trim() : val?.trim();
  };
  const headerUserId =
    readHeader('x-tenant-user-id') || readHeader('x-user-id');
  const headerTenantId = readHeader('x-tenant-id');

  const workspaceKey = validSession
    ? validSession.workspaceKey
    : headerTenantId || headerUserId
      ? `tenant:${headerTenantId || 'default'}:${headerUserId || 'user'}`
      : DEFAULT_WORKSPACE_KEY;

  const tokPayload = decryptTokenPayload(cookies[GMAIL_TOKEN_COOKIE_NAME]);
  const cookieTokens =
    tokPayload && tokPayload.workspaceKey === workspaceKey
      ? tokPayload.tokens
      : null;

  return {
    workspaceKey,
    user: validSession?.user ?? null,
    cookieTokens,
  };
}

@Injectable()
export class AuthService {
  constructor(private readonly storage: StorageService) {}

  getFrontendOrigin(): string {
    const explicit = process.env.FRONTEND_URL?.trim();
    if (explicit) return explicit.replace(/\/$/, '');
    const corsFirst = process.env.CORS_ORIGIN?.split(',')[0]?.trim();
    if (corsFirst) return corsFirst.replace(/\/$/, '');
    return 'http://localhost:3000';
  }

  getOAuthConfig() {
    const clientId =
      process.env.GOOGLE_CLIENT_ID?.trim() ||
      process.env.GMAIL_CLIENT_ID?.trim() ||
      '';
    const clientSecret =
      process.env.GOOGLE_CLIENT_SECRET?.trim() ||
      process.env.GMAIL_CLIENT_SECRET?.trim() ||
      '';
    const port = process.env.API_PORT?.trim() || '4000';
    const redirectUri =
      process.env.GOOGLE_REDIRECT_URI?.trim() ||
      `http://localhost:${port}/api/auth/google/callback`;

    const missingEnvVars: string[] = [];
    if (!clientId) missingEnvVars.push('GOOGLE_CLIENT_ID');
    if (!clientSecret) missingEnvVars.push('GOOGLE_CLIENT_SECRET');

    return {
      clientId,
      clientSecret,
      redirectUri,
      missingEnvVars,
      oauthConfigured: Boolean(clientId && clientSecret),
    };
  }

  applyCookies(res: Response, mutations: CookieMutation[]): void {
    const secure = this.getFrontendOrigin().toLowerCase().startsWith('https://');
    for (const m of mutations) {
      res.cookie(m.name, m.value, {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        secure,
        maxAge: m.maxAge * 1000,
      });
    }
  }

  resolveSession(headers: Record<string, string | string[] | undefined>): {
    workspaceKey: string;
    auth: AuthSessionState;
    gmailTokens: GmailOAuthTokens | null;
  } {
    const cfg = this.getOAuthConfig();
    const smtpCfg = getSmtpConfig();
    const { workspaceKey, user, cookieTokens } = readSessionFromHeaders(headers);
    const storedTokens = this.storage.getGmailTokens(workspaceKey);
    const gmailTokens = storedTokens ?? cookieTokens;

    const legacyRefresh = process.env.GMAIL_REFRESH_TOKEN?.trim();
    const hasToken = Boolean(
      gmailTokens?.accessToken ||
        gmailTokens?.refreshToken ||
        (cfg.oauthConfigured && legacyRefresh)
    );
    const gmailConnected =
      hasToken &&
      (gmailTokens?.scope ? hasGmailComposeScope(gmailTokens.scope) : true);

    return {
      workspaceKey,
      gmailTokens,
      auth: {
        mode: user ? user.provider : 'unauthenticated',
        authenticated: Boolean(user),
        oauthConfigured: cfg.oauthConfigured,
        emailOtpEnabled: true,
        smtpConfigured: smtpCfg.smtpConfigured,
        gmailConnected,
        user: user
          ? {
              ...user,
              gmailConnected,
              gmailScope: gmailTokens?.scope ?? user.gmailScope,
            }
          : null,
        redirectUri: cfg.redirectUri,
        missingEnvVars: cfg.missingEnvVars.length > 0 ? cfg.missingEnvVars : undefined,
        missingSmtpEnvVars:
          smtpCfg.missingEnvVars.length > 0 ? smtpCfg.missingEnvVars : undefined,
      },
    };
  }

  createAuthStart(options: {
    returnTo?: string;
    includeGmail?: boolean;
    flow?: 'signin' | 'gmail';
  }): { url: string; state: string; cookies: CookieMutation[] } {
    const cfg = this.getOAuthConfig();
    if (!cfg.oauthConfigured) {
      throw new BadRequestException(
        `Google OAuth is not configured (${cfg.missingEnvVars.join(
          ', '
        )} missing). Configure GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET or sign in with Email OTP.`
      );
    }

    const state = randomBytes(24).toString('hex');
    const safeReturnTo = isValidSafeReturnPath(options.returnTo);
    const includeGmail = options.includeGmail ?? true;
    const flow = options.flow ?? 'signin';

    this.storage.saveGmailOAuthState(state, safeReturnTo, flow, includeGmail);

    const stateToken = signPayload({
      state,
      returnTo: safeReturnTo,
      flow,
      includeGmail,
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

  buildFrontendRedirectUrl(
    returnPath: string,
    params: Record<string, string>
  ): string {
    const target = new URL(
      isValidSafeReturnPath(returnPath),
      this.getFrontendOrigin()
    );
    for (const [key, value] of Object.entries(params)) {
      if (value) target.searchParams.set(key, value);
    }
    return target.toString();
  }

  buildSessionCookie(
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

  buildTokenCookie(
    workspaceKey: string,
    tokens: GmailOAuthTokens
  ): CookieMutation {
    return {
      name: GMAIL_TOKEN_COOKIE_NAME,
      value: encryptTokenPayload({ workspaceKey, tokens }),
      maxAge: SESSION_TTL_SECONDS,
    };
  }

  async handleCallback(options: {
    headers: Record<string, string | string[] | undefined>;
    code?: string;
    state?: string;
    oauthError?: string;
    defaultFlow?: 'signin' | 'gmail';
  }): Promise<{ redirectUrl: string; cookies: CookieMutation[] }> {
    const flowFallback = options.defaultFlow ?? 'signin';
    const errKey = flowFallback === 'gmail' ? 'gmail' : 'auth';
    const clearStateCookie: CookieMutation = {
      name: OAUTH_STATE_COOKIE_NAME,
      value: '',
      maxAge: 0,
    };

    if (options.oauthError) {
      return {
        redirectUrl: this.buildFrontendRedirectUrl(
          flowFallback === 'gmail' ? '/packets' : '/',
          {
            [errKey]: 'error',
            reason:
              options.oauthError === 'access_denied'
                ? 'Google authorization was cancelled.'
                : `Google OAuth error: ${options.oauthError}`,
          }
        ),
        cookies: [clearStateCookie],
      };
    }

    if (!options.code || !options.state) {
      return {
        redirectUrl: this.buildFrontendRedirectUrl(
          flowFallback === 'gmail' ? '/packets' : '/',
          {
            [errKey]: 'error',
            reason: 'Missing OAuth authorization code or state.',
          }
        ),
        cookies: [clearStateCookie],
      };
    }

    const cookies = parseHeaderCookies(options.headers);
    const cookieState = verifySignedPayload<SignedOAuthStatePayload>(
      cookies[OAUTH_STATE_COOKIE_NAME]
    );
    const storedState = this.storage.consumeGmailOAuthState(options.state);

    const validCookieState =
      cookieState &&
      cookieState.state === options.state &&
      Date.now() - cookieState.createdAt <= OAUTH_STATE_TTL_SECONDS * 1000
        ? cookieState
        : null;

    const consumed = validCookieState
      ? { returnTo: validCookieState.returnTo, flow: validCookieState.flow }
      : storedState
        ? { returnTo: storedState.returnTo, flow: storedState.flow }
        : null;

    if (!consumed) {
      return {
        redirectUrl: this.buildFrontendRedirectUrl(
          flowFallback === 'gmail' ? '/packets' : '/',
          {
            [errKey]: 'error',
            reason: 'Invalid or expired OAuth session. Please try signing in again.',
          }
        ),
        cookies: [clearStateCookie],
      };
    }

    const activeErrKey = consumed.flow === 'gmail' ? 'gmail' : 'auth';
    const cfg = this.getOAuthConfig();
    if (!cfg.oauthConfigured) {
      return {
        redirectUrl: this.buildFrontendRedirectUrl(consumed.returnTo, {
          [activeErrKey]: 'error',
          reason: 'Google OAuth credentials are missing on the server.',
        }),
        cookies: [clearStateCookie],
      };
    }

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: options.code,
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
        redirect_uri: cfg.redirectUri,
        grant_type: 'authorization_code',
      }),
    });

    const tokenData = (await tokenRes.json().catch(() => ({}))) as GoogleTokenResponse;
    if (!tokenRes.ok || !tokenData.access_token) {
      return {
        redirectUrl: this.buildFrontendRedirectUrl(consumed.returnTo, {
          [activeErrKey]: 'error',
          reason:
            tokenData.error_description ||
            tokenData.error ||
            `Unable to exchange OAuth code (HTTP ${tokenRes.status}).`,
        }),
        cookies: [clearStateCookie],
      };
    }

    let userInfo: GoogleUserInfoResponse | null = null;
    try {
      const uiRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
        signal: AbortSignal.timeout(5000),
      });
      if (uiRes.ok) {
        userInfo = (await uiRes.json()) as GoogleUserInfoResponse;
      }
    } catch {
      // ignore userinfo error and fall back to id_token
    }

    if (!userInfo && tokenData.id_token) {
      const parts = tokenData.id_token.split('.');
      if (parts[1]) {
        try {
          userInfo = JSON.parse(
            Buffer.from(parts[1], 'base64url').toString('utf8')
          ) as GoogleUserInfoResponse;
        } catch {
          // ignore invalid JWT payload
        }
      }
    }

    const scopeStr = tokenData.scope || GOOGLE_SIGNIN_SCOPES;
    const gmailGranted = hasGmailComposeScope(scopeStr);
    const currentSession = this.resolveSession(options.headers);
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

    const existing = this.storage.getGmailTokens(workspaceKey);
    const expiryDate =
      typeof tokenData.expires_in === 'number'
        ? Date.now() + tokenData.expires_in * 1000
        : undefined;

    const tokens: GmailOAuthTokens = {
      accessToken: tokenData.access_token,
      refreshToken: tokenData.refresh_token || existing?.refreshToken,
      expiryDate,
      scope: scopeStr,
      accountEmail: email || existing?.accountEmail,
      connectedAt: new Date().toISOString(),
    };
    this.storage.saveGmailTokens(tokens, workspaceKey);

    const outCookies: CookieMutation[] = [clearStateCookie];
    if (gmailGranted) {
      outCookies.push(this.buildTokenCookie(workspaceKey, tokens));
    }
    if (preserveSignedInWorkspace && currentSession.auth.user) {
      outCookies.push(
        this.buildSessionCookie(
          {
            ...currentSession.auth.user,
            gmailConnected: gmailGranted,
            gmailScope: scopeStr,
          },
          workspaceKey
        )
      );
    } else if (sub || email) {
      outCookies.push(
        this.buildSessionCookie(
          {
            id: workspaceKey,
            provider: 'google',
            email,
            name:
              userInfo?.name?.trim() ||
              email?.split('@')[0] ||
              'Google Account',
            avatarUrl: userInfo?.picture?.trim() || undefined,
            gmailConnected: gmailGranted,
            gmailScope: scopeStr,
            signedInAt: new Date().toISOString(),
          },
          workspaceKey
        )
      );
    }

    const successParams: Record<string, string> =
      consumed.flow === 'gmail' ? { gmail: 'connected' } : { auth: 'signed_in' };

    return {
      redirectUrl: this.buildFrontendRedirectUrl(consumed.returnTo, successParams),
      cookies: outCookies,
    };
  }

  async sendEmailOtp(
    headers: Record<string, string | string[] | undefined>,
    rawEmail?: string
  ): Promise<{ response: SendEmailOtpResponse; cookies: CookieMutation[] }> {
    const email = normalizeEmailAddress(rawEmail);
    const now = Date.now();
    const cookies = parseHeaderCookies(headers);
    const cookieChallenge = verifySignedPayload<SignedOtpChallengePayload>(
      cookies[OTP_CHALLENGE_COOKIE_NAME]
    );
    const cookieSameEmail =
      cookieChallenge && cookieChallenge.email === email ? cookieChallenge : null;

    const storeTimestamps = this.storage.getEmailOtpRateTimestamps(
      email,
      OTP_RATE_WINDOW_MS
    );
    const lastSentAt = Math.max(
      storeTimestamps[storeTimestamps.length - 1] ?? 0,
      cookieSameEmail?.issuedAt ?? 0
    );

    if (lastSentAt > 0 && now - lastSentAt < OTP_RESEND_COOLDOWN_SECONDS * 1000) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((OTP_RESEND_COOLDOWN_SECONDS * 1000 - (now - lastSentAt)) / 1000)
      );
      throw new OtpAuthException(
        {
          message: `Please wait ${retryAfterSeconds}s before requesting another verification code.`,
          code: 'OTP_RATE_LIMITED',
          retryAfterSeconds,
        },
        HttpStatus.TOO_MANY_REQUESTS,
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
      throw new OtpAuthException(
        {
          message: `Too many verification codes requested for this email. Try again in ${Math.ceil(
            retryAfterSeconds / 60
          )} minute(s).`,
          code: 'OTP_RATE_LIMITED',
          retryAfterSeconds,
        },
        HttpStatus.TOO_MANY_REQUESTS,
        { retryAfterSeconds }
      );
    }

    const readHeader = (name: string) => {
      const val = headers[name.toLowerCase()] ?? headers[name];
      return Array.isArray(val) ? val[0]?.trim() : val?.trim();
    };
    const requestOriginOrHost =
      readHeader('x-forwarded-host')?.split(',')[0]?.trim() ||
      readHeader('origin') ||
      readHeader('host') ||
      this.getFrontendOrigin();

    const smtpCfg = getSmtpConfig();
    const allowLocalFallback =
      isLocalHostOrigin(requestOriginOrHost) ||
      isLocalHostOrigin(this.getFrontendOrigin()) ||
      process.env.NODE_ENV !== 'production' ||
      process.env.AUTH_OTP_LOCAL_PREVIEW?.trim() === 'true';

    if (!smtpCfg.smtpConfigured && !allowLocalFallback) {
      throw new OtpAuthException(
        {
          message: `Email delivery is not configured (${smtpCfg.missingEnvVars.join(
            ', '
          )} missing). Configure SMTP credentials or use Sign in with Google.`,
          code: 'SMTP_NOT_CONFIGURED',
          missingSmtpEnvVars: smtpCfg.missingEnvVars,
        },
        HttpStatus.SERVICE_UNAVAILABLE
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

    if (smtpCfg.smtpConfigured) {
      try {
        await sendEmailOtpMail({
          to: email,
          code,
          expiresInMinutes: Math.round(OTP_TTL_SECONDS / 60),
        });
      } catch {
        throw new OtpAuthException(
          {
            message:
              'Unable to send verification email via configured SMTP server. Verify SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, and MAIL_FROM.',
            code: 'SMTP_SEND_FAILED',
          },
          HttpStatus.BAD_GATEWAY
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

    this.storage.recordEmailOtpSend(email, now, OTP_RATE_WINDOW_MS);
    this.storage.saveEmailOtpChallenge({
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
          missingSmtpEnvVars: smtpCfg.missingEnvVars,
          message:
            'SMTP env vars are not configured on this local server. Use the local verification code below to complete sign-in, or configure SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, and MAIL_FROM for live email delivery.',
        };

    return {
      response,
      cookies: [challengeCookie],
    };
  }

  async verifyEmailOtp(
    headers: Record<string, string | string[] | undefined>,
    payload: VerifyEmailOtpRequest
  ): Promise<{ response: VerifyEmailOtpResponse; cookies: CookieMutation[] }> {
    const email = normalizeEmailAddress(payload.email);
    const code = payload.code?.trim() ?? '';
    if (!/^\d{6}$/.test(code)) {
      throw new OtpAuthException(
        {
          message: 'Enter the 6-digit numeric verification code.',
          code: 'OTP_INVALID_FORMAT',
        },
        HttpStatus.BAD_REQUEST
      );
    }

    const cookies = parseHeaderCookies(headers);
    const cookieChallenge = verifySignedPayload<SignedOtpChallengePayload>(
      cookies[OTP_CHALLENGE_COOKIE_NAME]
    );
    const cookieMatch =
      cookieChallenge && cookieChallenge.email === email ? cookieChallenge : null;
    const storeMatch = this.storage.getEmailOtpChallenge(
      email,
      cookieMatch?.challengeId
    );

    const clearChallengeCookie: CookieMutation = {
      name: OTP_CHALLENGE_COOKIE_NAME,
      value: '',
      maxAge: 0,
    };

    if (storeMatch?.consumed) {
      throw new OtpAuthException(
        {
          message:
            'This verification code has already been used. Request a new 6-digit code.',
          code: 'OTP_INVALID',
        },
        HttpStatus.BAD_REQUEST,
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
      throw new OtpAuthException(
        {
          message:
            'No active verification code found for this email. Request a new 6-digit code.',
          code: 'OTP_INVALID',
        },
        HttpStatus.BAD_REQUEST
      );
    }

    const now = Date.now();
    if (now > activeChallenge.expiresAt) {
      this.storage.consumeEmailOtpChallenge(activeChallenge.challengeId);
      throw new OtpAuthException(
        {
          message:
            'That verification code has expired. Request a new 6-digit code.',
          code: 'OTP_EXPIRED',
        },
        HttpStatus.BAD_REQUEST,
        { cookies: [clearChallengeCookie] }
      );
    }

    if (activeChallenge.attempts >= OTP_MAX_VERIFY_ATTEMPTS) {
      this.storage.consumeEmailOtpChallenge(activeChallenge.challengeId);
      throw new OtpAuthException(
        {
          message:
            'Too many incorrect attempts. Request a new verification code.',
          code: 'OTP_MAX_ATTEMPTS',
        },
        HttpStatus.TOO_MANY_REQUESTS,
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
      this.storage.incrementEmailOtpAttempts(activeChallenge.challengeId);

      if (nextAttempts >= OTP_MAX_VERIFY_ATTEMPTS) {
        this.storage.consumeEmailOtpChallenge(activeChallenge.challengeId);
        throw new OtpAuthException(
          {
            message:
              'Too many incorrect attempts. Request a new verification code.',
            code: 'OTP_MAX_ATTEMPTS',
          },
          HttpStatus.TOO_MANY_REQUESTS,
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

      throw new OtpAuthException(
        {
          message: `Invalid verification code. ${
            OTP_MAX_VERIFY_ATTEMPTS - nextAttempts
          } attempt(s) remaining.`,
          code: 'OTP_INVALID',
        },
        HttpStatus.BAD_REQUEST,
        {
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

    this.storage.consumeEmailOtpChallenge(activeChallenge.challengeId);

    const workspaceKey = `email:${email}`;
    const storedTokens = this.storage.getGmailTokens(workspaceKey);
    const tokPayload = decryptTokenPayload(cookies[GMAIL_TOKEN_COOKIE_NAME]);
    const cookieTokens =
      tokPayload && tokPayload.workspaceKey === workspaceKey
        ? tokPayload.tokens
        : null;
    const gmailTokens = storedTokens ?? cookieTokens;

    const cfg = this.getOAuthConfig();
    const smtpCfg = getSmtpConfig();
    const legacyRefresh = process.env.GMAIL_REFRESH_TOKEN?.trim();
    const hasToken = Boolean(
      gmailTokens?.accessToken ||
        gmailTokens?.refreshToken ||
        (cfg.oauthConfigured && legacyRefresh)
    );
    const gmailConnected =
      hasToken &&
      (gmailTokens?.scope ? hasGmailComposeScope(gmailTokens.scope) : true);

    const storedProfile = this.storage.getProfile(workspaceKey);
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
      emailOtpEnabled: true,
      smtpConfigured: smtpCfg.smtpConfigured,
      gmailConnected,
      user,
      redirectUri: cfg.redirectUri,
      missingEnvVars: cfg.missingEnvVars.length > 0 ? cfg.missingEnvVars : undefined,
      missingSmtpEnvVars:
        smtpCfg.missingEnvVars.length > 0 ? smtpCfg.missingEnvVars : undefined,
    };

    return {
      response: {
        authenticated: true,
        session,
      },
      cookies: [
        this.buildSessionCookie(user, workspaceKey),
        clearChallengeCookie,
      ],
    };
  }

  async signOut(
    headers: Record<string, string | string[] | undefined>
  ): Promise<{ signedOut: boolean; cookies: CookieMutation[] }> {
    const session = this.resolveSession(headers);
    const revokeToken =
      session.gmailTokens?.refreshToken || session.gmailTokens?.accessToken;
    if (revokeToken) {
      try {
        await fetch('https://oauth2.googleapis.com/revoke', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ token: revokeToken }),
        });
      } catch {
        // best-effort token revocation
      }
    }
    this.storage.clearGmailTokens(session.workspaceKey);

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
}
