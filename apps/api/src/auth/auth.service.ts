import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'crypto';
import { BadRequestException, Injectable } from '@nestjs/common';
import {
  GOOGLE_IDENTITY_SCOPES,
  GOOGLE_SIGNIN_SCOPES,
  hasGmailComposeScope,
  isValidSafeReturnPath,
  type AuthSessionState,
  type AuthSessionUser,
  type GmailOAuthTokens,
} from '@jobcraft/shared';
import type { Response } from 'express';
import { DEFAULT_WORKSPACE_KEY, StorageService } from '../storage/storage.service';

export const SESSION_COOKIE_NAME = 'jc_session';
export const OAUTH_STATE_COOKIE_NAME = 'jc_oauth_state';
export const GMAIL_TOKEN_COOKIE_NAME = 'jc_gmail_tok';

const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
const OAUTH_STATE_TTL_SECONDS = 10 * 60;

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

  return 'jobcraft-local-demo-session-key';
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
        mode: user ? 'google' : 'demo',
        authenticated: Boolean(user),
        oauthConfigured: cfg.oauthConfigured,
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
        )} missing). Demo Mode remains active locally without login.`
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
    const workspaceKey = sub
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
      connectedAt: new Date().toISOString(),
    };
    this.storage.saveGmailTokens(tokens, workspaceKey);

    const outCookies: CookieMutation[] = [clearStateCookie];
    if (gmailGranted) {
      outCookies.push(this.buildTokenCookie(workspaceKey, tokens));
    }
    if (sub || email) {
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
      ],
    };
  }
}
