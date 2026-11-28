import { randomBytes, randomUUID } from 'crypto';
import {
  buildGmailDraftMimeMessage,
  buildGmailDraftUrl,
  GMAIL_COMPOSE_SCOPE,
  isValidSafeReturnPath,
  resolveBrandConfig,
  type CreateGmailDraftRequest,
  type CreateGmailDraftResponse,
  type GmailAuthUrlResponse,
  type GmailConnectionStatus,
} from '@jobcraft/shared';
import { buildAtsResumePdfBytes } from '@/lib/pdf';
import {
  clearStoredGmailTokens,
  consumeStoredGmailOAuthState,
  getStoredGmailTokens,
  saveStoredGmailOAuthState,
  saveStoredGmailTokens,
} from './store';

interface OAuthConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  missingEnvVars: string[];
}

interface GoogleTokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
  error_description?: string;
}

export class GmailApiError extends Error {
  readonly statusCode: number;
  readonly code?: string;

  constructor(message: string, statusCode = 400, code?: string) {
    super(message);
    this.name = 'GmailApiError';
    this.statusCode = statusCode;
    this.code = code;
  }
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
    return 'http://localhost:3000';
  }
}

function getOAuthConfig(requestOrigin = 'http://localhost:3000'): OAuthConfig {
  const clientId =
    process.env.GOOGLE_CLIENT_ID?.trim() ||
    process.env.GMAIL_CLIENT_ID?.trim() ||
    '';
  const clientSecret =
    process.env.GOOGLE_CLIENT_SECRET?.trim() ||
    process.env.GMAIL_CLIENT_SECRET?.trim() ||
    '';
  const redirectUri =
    process.env.GOOGLE_REDIRECT_URI?.trim() ||
    `${requestOrigin.replace(/\/$/, '')}/api/gmail/callback`;

  const missingEnvVars: string[] = [];
  if (!clientId) missingEnvVars.push('GOOGLE_CLIENT_ID');
  if (!clientSecret) missingEnvVars.push('GOOGLE_CLIENT_SECRET');
  if (!redirectUri) missingEnvVars.push('GOOGLE_REDIRECT_URI');

  return { clientId, clientSecret, redirectUri, missingEnvVars };
}

export function getGmailConnectionStatus(
  requestOrigin = 'http://localhost:3000'
): GmailConnectionStatus {
  const cfg = getOAuthConfig(requestOrigin);
  const oauthConfigured = Boolean(cfg.clientId && cfg.clientSecret);
  const stored = getStoredGmailTokens();
  const legacyRefresh = process.env.GMAIL_REFRESH_TOKEN?.trim();
  const connected = Boolean(
    stored?.accessToken ||
      stored?.refreshToken ||
      (oauthConfigured && legacyRefresh)
  );

  return {
    oauthConfigured,
    connected,
    scope: stored?.scope || (connected ? GMAIL_COMPOSE_SCOPE : undefined),
    connectedAt: stored?.connectedAt,
    redirectUri: cfg.redirectUri,
    missingEnvVars: cfg.missingEnvVars.length > 0 ? cfg.missingEnvVars : undefined,
  };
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

export function createGmailAuthUrl(
  returnTo?: string,
  requestOrigin = 'http://localhost:3000'
): GmailAuthUrlResponse {
  const cfg = getOAuthConfig(requestOrigin);
  if (!cfg.clientId || !cfg.clientSecret) {
    throw new GmailApiError(
      `Google OAuth is not configured (${cfg.missingEnvVars.join(', ')} missing). Configure GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and GOOGLE_REDIRECT_URI.`,
      400
    );
  }

  const state = randomBytes(24).toString('hex');
  const safeReturnTo = isValidSafeReturnPath(returnTo);
  saveStoredGmailOAuthState(state, safeReturnTo);

  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.searchParams.set('client_id', cfg.clientId);
  url.searchParams.set('redirect_uri', cfg.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', GMAIL_COMPOSE_SCOPE);
  url.searchParams.set('access_type', 'offline');
  url.searchParams.set('prompt', 'consent');
  url.searchParams.set('include_granted_scopes', 'true');
  url.searchParams.set('state', state);

  return { url: url.toString(), state };
}

export async function handleGmailCallback(
  code?: string,
  state?: string,
  oauthError?: string,
  requestOrigin = 'http://localhost:3000'
): Promise<{ redirectUrl: string }> {
  if (oauthError) {
    return {
      redirectUrl: buildFrontendRedirectUrl(
        '/packets',
        {
          gmail: 'error',
          reason:
            oauthError === 'access_denied'
              ? 'Google authorization was cancelled.'
              : `Google OAuth error: ${oauthError}`,
        },
        requestOrigin
      ),
    };
  }

  if (!code || !state) {
    return {
      redirectUrl: buildFrontendRedirectUrl(
        '/packets',
        {
          gmail: 'error',
          reason: 'Missing OAuth authorization code or state.',
        },
        requestOrigin
      ),
    };
  }

  const consumed = consumeStoredGmailOAuthState(state);
  if (!consumed) {
    return {
      redirectUrl: buildFrontendRedirectUrl(
        '/packets',
        {
          gmail: 'error',
          reason: 'Invalid or expired OAuth session. Please try connecting again.',
        },
        requestOrigin
      ),
    };
  }

  const cfg = getOAuthConfig(requestOrigin);
  if (!cfg.clientId || !cfg.clientSecret) {
    return {
      redirectUrl: buildFrontendRedirectUrl(
        consumed.returnTo,
        {
          gmail: 'error',
          reason: 'Google OAuth credentials are missing on the server.',
        },
        requestOrigin
      ),
    };
  }

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      redirect_uri: cfg.redirectUri,
      grant_type: 'authorization_code',
    }),
  });

  const tokenData = (await tokenRes.json().catch(() => ({}))) as GoogleTokenResponse;
  if (!tokenRes.ok || !tokenData.access_token) {
    return {
      redirectUrl: buildFrontendRedirectUrl(
        consumed.returnTo,
        {
          gmail: 'error',
          reason:
            tokenData.error_description ||
            tokenData.error ||
            `Unable to exchange OAuth code (HTTP ${tokenRes.status}).`,
        },
        requestOrigin
      ),
    };
  }

  const existing = getStoredGmailTokens();
  const expiryDate =
    typeof tokenData.expires_in === 'number'
      ? Date.now() + tokenData.expires_in * 1000
      : undefined;

  saveStoredGmailTokens({
    accessToken: tokenData.access_token,
    refreshToken: tokenData.refresh_token || existing?.refreshToken,
    expiryDate,
    scope: tokenData.scope || GMAIL_COMPOSE_SCOPE,
    connectedAt: new Date().toISOString(),
  });

  return {
    redirectUrl: buildFrontendRedirectUrl(
      consumed.returnTo,
      { gmail: 'connected' },
      requestOrigin
    ),
  };
}

export async function disconnectGmailAccount(): Promise<{ disconnected: boolean }> {
  const stored = getStoredGmailTokens();
  const revokeToken = stored?.refreshToken || stored?.accessToken;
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
  clearStoredGmailTokens();
  return { disconnected: true };
}

async function resolveAccessToken(
  forceRefresh = false,
  requestOrigin = 'http://localhost:3000'
): Promise<string> {
  const cfg = getOAuthConfig(requestOrigin);
  const stored = getStoredGmailTokens();
  const legacyRefresh = process.env.GMAIL_REFRESH_TOKEN?.trim();

  if (
    !forceRefresh &&
    stored?.accessToken &&
    (!stored.expiryDate || stored.expiryDate - Date.now() > 60_000)
  ) {
    return stored.accessToken;
  }

  const refreshToken = stored?.refreshToken || legacyRefresh;
  if (!refreshToken) {
    if (!forceRefresh && stored?.accessToken && !stored.expiryDate) {
      return stored.accessToken;
    }
    throw new GmailApiError(
      'Connect your Gmail account first to create drafts with PDF attachments.',
      401,
      'GMAIL_NOT_CONNECTED'
    );
  }

  if (!cfg.clientId || !cfg.clientSecret) {
    throw new GmailApiError(
      'Google OAuth credentials are not configured on the server.',
      401,
      'GMAIL_NOT_CONNECTED'
    );
  }

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });

  const tokenData = (await tokenRes.json().catch(() => ({}))) as GoogleTokenResponse;
  if (!tokenRes.ok || !tokenData.access_token) {
    if (
      tokenData.error === 'invalid_grant' ||
      tokenRes.status === 400 ||
      tokenRes.status === 401
    ) {
      clearStoredGmailTokens();
      throw new GmailApiError(
        'Gmail authorization expired or was revoked. Please reconnect Gmail.',
        401,
        'GMAIL_REAUTH_REQUIRED'
      );
    }
    throw new GmailApiError(
      tokenData.error_description ||
        `Unable to refresh Gmail OAuth token (HTTP ${tokenRes.status}).`,
      400
    );
  }

  const expiryDate =
    typeof tokenData.expires_in === 'number'
      ? Date.now() + tokenData.expires_in * 1000
      : undefined;

  saveStoredGmailTokens({
    accessToken: tokenData.access_token,
    refreshToken: tokenData.refresh_token || refreshToken,
    expiryDate,
    scope: tokenData.scope || stored?.scope || GMAIL_COMPOSE_SCOPE,
    connectedAt: stored?.connectedAt || new Date().toISOString(),
  });

  return tokenData.access_token;
}

export async function createGmailDraftServer(
  dto: CreateGmailDraftRequest,
  requestOrigin = 'http://localhost:3000'
): Promise<CreateGmailDraftResponse> {
  if (!dto.subject?.trim() || !dto.body?.trim()) {
    throw new GmailApiError('Email subject and body are required.', 400);
  }

  let pdfBase64 = dto.pdfBase64?.trim();
  if (!pdfBase64 && dto.resumeMarkdown?.trim()) {
    const pdfBytes = await buildAtsResumePdfBytes(dto.resumeMarkdown);
    pdfBase64 = Buffer.from(pdfBytes).toString('base64');
  }

  const brand = resolveBrandConfig(process.env);
  let rawMime: string;
  try {
    rawMime = buildGmailDraftMimeMessage({
      to: dto.to,
      subject: dto.subject,
      body: dto.body,
      pdfBase64,
      filename: dto.filename,
      boundary: `${brand.storagePrefix}_${randomUUID().replace(/-/g, '')}`,
    });
  } catch (error) {
    throw new GmailApiError(
      error instanceof Error ? error.message : 'Invalid email or PDF attachment.',
      400
    );
  }

  const rawEncoded = Buffer.from(rawMime, 'utf8').toString('base64url');
  const postDraft = async (accessToken: string) =>
    fetch('https://gmail.googleapis.com/gmail/v1/users/me/drafts', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        message: {
          raw: rawEncoded,
        },
      }),
    });

  let accessToken = await resolveAccessToken(false, requestOrigin);
  let draftRes = await postDraft(accessToken);

  if (draftRes.status === 401) {
    accessToken = await resolveAccessToken(true, requestOrigin);
    draftRes = await postDraft(accessToken);
  }

  if (!draftRes.ok) {
    if (draftRes.status === 401) {
      clearStoredGmailTokens();
      throw new GmailApiError(
        'Gmail authorization expired or was revoked. Please reconnect Gmail.',
        401,
        'GMAIL_REAUTH_REQUIRED'
      );
    }
    if (draftRes.status === 403) {
      throw new GmailApiError(
        'Gmail draft creation was denied (HTTP 403). Confirm the gmail.compose scope was granted.',
        400
      );
    }
    const errBody = (await draftRes.json().catch(() => ({}))) as {
      error?: { message?: string };
    };
    throw new GmailApiError(
      errBody.error?.message ||
        `Gmail Draft creation failed (HTTP ${draftRes.status}).`,
      400
    );
  }

  const draftData = (await draftRes.json()) as {
    id?: string;
    message?: { id?: string };
  };
  const draftId = draftData.id || 'created';
  const messageId = draftData.message?.id || '';

  return {
    draftId,
    messageId,
    gmailDraftUrl: buildGmailDraftUrl(messageId),
  };
}
