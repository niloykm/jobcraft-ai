import { randomUUID } from 'crypto';
import {
  buildGmailDraftMimeMessage,
  buildGmailDraftUrl,
  GMAIL_COMPOSE_SCOPE,
  GOOGLE_IDENTITY_SCOPES,
  hasGmailComposeScope,
  resolveBrandConfig,
  type CreateGmailDraftRequest,
  type CreateGmailDraftResponse,
  type GmailAuthUrlResponse,
  type GmailConnectionStatus,
  type GmailOAuthTokens,
} from '@jobcraft/shared';
import { buildAtsResumePdfBytes } from '@/lib/pdf';
import {
  buildFrontendRedirectUrl,
  buildSessionCookieMutation,
  buildTokenCookieMutation,
  type CookieMutation,
  createGoogleAuthStart,
  GMAIL_TOKEN_COOKIE_NAME,
  getGoogleOAuthConfig,
  getRequestOrigin,
  GmailApiError,
  handleGoogleOAuthCallback,
  resolveRequestSession,
} from './auth';
import {
  clearStoredGmailTokens,
  saveStoredGmailTokens,
} from './store';

export { buildFrontendRedirectUrl, getRequestOrigin, GmailApiError };

interface GoogleTokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
  error_description?: string;
}

export function getGmailConnectionStatus(req: Request): GmailConnectionStatus {
  const origin = getRequestOrigin(req);
  const cfg = getGoogleOAuthConfig(origin);
  const session = resolveRequestSession(req);
  const stored = session.gmailTokens;
  const connected = session.auth.gmailConnected;

  return {
    oauthConfigured: cfg.oauthConfigured,
    connected,
    accountEmail: connected
      ? stored?.accountEmail || session.auth.user?.email
      : undefined,
    scope: stored?.scope || (connected ? GMAIL_COMPOSE_SCOPE : undefined),
    connectedAt: stored?.connectedAt,
    redirectUri: cfg.redirectUri,
    missingEnvVars: cfg.missingEnvVars.length > 0 ? cfg.missingEnvVars : undefined,
    invalidEnvVars: cfg.invalidEnvVars.length > 0 ? cfg.invalidEnvVars : undefined,
  };
}

export function createGmailAuthUrl(
  returnTo?: string,
  requestOrigin = 'http://localhost:3000'
): GmailAuthUrlResponse & { cookies: CookieMutation[] } {
  return createGoogleAuthStart({
    returnTo,
    includeGmail: true,
    flow: 'gmail',
    requestOrigin,
  });
}

export async function handleGmailCallback(
  req: Request,
  code?: string,
  state?: string,
  oauthError?: string,
  requestOrigin?: string
): Promise<{ redirectUrl: string; cookies: CookieMutation[] }> {
  return handleGoogleOAuthCallback({
    req,
    code,
    state,
    oauthError,
    requestOrigin,
    defaultFlow: 'gmail',
  });
}

export async function disconnectGmailAccount(req: Request): Promise<{
  disconnected: boolean;
  cookies: CookieMutation[];
}> {
  const session = resolveRequestSession(req);
  const stored = session.gmailTokens;
  const revokeToken = stored?.refreshToken || stored?.accessToken;
  if (revokeToken) {
    try {
      await fetch('https://oauth2.googleapis.com/revoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: revokeToken }),
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      // best-effort token revocation
    }
  }
  clearStoredGmailTokens(session.workspaceKey);

  const cookies: CookieMutation[] = [
    { name: GMAIL_TOKEN_COOKIE_NAME, value: '', maxAge: 0 },
  ];
  if (session.auth.user) {
    cookies.push(
      buildSessionCookieMutation(
        {
          ...session.auth.user,
          gmailConnected: false,
          gmailScope: GOOGLE_IDENTITY_SCOPES,
        },
        session.workspaceKey
      )
    );
  }

  return { disconnected: true, cookies };
}

async function resolveAccessToken(
  req: Request,
  forceRefresh = false
): Promise<{
  accessToken: string;
  refreshedTokens?: GmailOAuthTokens;
  workspaceKey: string;
}> {
  const origin = getRequestOrigin(req);
  const cfg = getGoogleOAuthConfig(origin);
  const session = resolveRequestSession(req);
  const stored = session.gmailTokens;
  const workspaceKey = session.workspaceKey;
  const legacyRefresh = process.env.GMAIL_REFRESH_TOKEN?.trim();

  if (stored && !hasGmailComposeScope(stored.scope)) {
    throw new GmailApiError(
      'Gmail draft permission (gmail.compose) has not been granted. Connect Gmail first to create drafts.',
      401,
      'GMAIL_NOT_CONNECTED'
    );
  }

  if (
    !forceRefresh &&
    stored?.accessToken &&
    (!stored.expiryDate || stored.expiryDate - Date.now() > 60_000)
  ) {
    return { accessToken: stored.accessToken, workspaceKey };
  }

  const refreshToken = stored?.refreshToken || legacyRefresh;
  if (!refreshToken) {
    if (!forceRefresh && stored?.accessToken && !stored.expiryDate) {
      return { accessToken: stored.accessToken, workspaceKey };
    }
    throw new GmailApiError(
      'Sign in with Google or connect Gmail first to create drafts with PDF attachments.',
      401,
      'GMAIL_NOT_CONNECTED'
    );
  }

  if (!cfg.oauthConfigured) {
    throw new GmailApiError(
      'Google OAuth credentials are not configured on the server.',
      401,
      'GMAIL_NOT_CONNECTED'
    );
  }

  let tokenRes: Response;
  try {
    tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
        refresh_token: refreshToken,
        grant_type: 'refresh_token',
      }),
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw new GmailApiError(
      'Unable to reach Google OAuth token endpoint to refresh Gmail access. Please try again.',
      502,
      'GMAIL_UPSTREAM_ERROR'
    );
  }

  const tokenData = (await tokenRes.json().catch(() => ({}))) as GoogleTokenResponse;
  if (!tokenRes.ok || !tokenData.access_token) {
    if (
      tokenData.error === 'invalid_grant' ||
      tokenRes.status === 400 ||
      tokenRes.status === 401
    ) {
      clearStoredGmailTokens(workspaceKey);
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

  const refreshedScope = tokenData.scope || stored?.scope || GMAIL_COMPOSE_SCOPE;
  if (!hasGmailComposeScope(refreshedScope)) {
    clearStoredGmailTokens(workspaceKey);
    throw new GmailApiError(
      'Gmail draft permission (gmail.compose) is no longer granted. Please reconnect Gmail.',
      401,
      'GMAIL_REAUTH_REQUIRED'
    );
  }

  const expiryDate =
    typeof tokenData.expires_in === 'number'
      ? Date.now() + tokenData.expires_in * 1000
      : undefined;

  const refreshedTokens: GmailOAuthTokens = {
    accessToken: tokenData.access_token,
    refreshToken: tokenData.refresh_token || refreshToken,
    expiryDate,
    scope: refreshedScope,
    accountEmail: stored?.accountEmail,
    connectedAt: stored?.connectedAt || new Date().toISOString(),
  };

  saveStoredGmailTokens(refreshedTokens, workspaceKey);
  return {
    accessToken: tokenData.access_token,
    refreshedTokens,
    workspaceKey,
  };
}

export async function createGmailDraftServer(
  dto: CreateGmailDraftRequest,
  req: Request
): Promise<CreateGmailDraftResponse & { cookies: CookieMutation[] }> {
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
  const postDraft = async (accessToken: string) => {
    try {
      return await fetch('https://gmail.googleapis.com/gmail/v1/users/me/drafts', {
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
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      throw new GmailApiError(
        'Unable to reach Gmail API to create draft. Please try again.',
        502,
        'GMAIL_UPSTREAM_ERROR'
      );
    }
  };

  let tokenInfo = await resolveAccessToken(req, false);
  let draftRes = await postDraft(tokenInfo.accessToken);

  if (draftRes.status === 401) {
    tokenInfo = await resolveAccessToken(req, true);
    draftRes = await postDraft(tokenInfo.accessToken);
  }

  if (!draftRes.ok) {
    if (draftRes.status === 401) {
      clearStoredGmailTokens(tokenInfo.workspaceKey);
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

  const cookies: CookieMutation[] = tokenInfo.refreshedTokens
    ? [buildTokenCookieMutation(tokenInfo.workspaceKey, tokenInfo.refreshedTokens)]
    : [];

  return {
    draftId,
    messageId,
    gmailDraftUrl: buildGmailDraftUrl(messageId),
    cookies,
  };
}
