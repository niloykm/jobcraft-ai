import { randomUUID } from 'crypto';
import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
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
import {
  AuthService,
  type CookieMutation,
  GMAIL_TOKEN_COOKIE_NAME,
} from '../auth/auth.service';
import { DEFAULT_WORKSPACE_KEY, StorageService } from '../storage/storage.service';

interface GoogleTokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
  error_description?: string;
}

@Injectable()
export class GmailService {
  constructor(
    private readonly storage: StorageService,
    private readonly authService: AuthService
  ) {}

  getStatus(
    headers: Record<string, string | string[] | undefined> = {}
  ): GmailConnectionStatus {
    const cfg = this.authService.getOAuthConfig(headers);
    const session = this.authService.resolveSession(headers);
    const stored = session.gmailTokens;

    return {
      oauthConfigured: cfg.oauthConfigured,
      connected: session.auth.gmailConnected,
      accountEmail: session.auth.gmailConnected
        ? stored?.accountEmail || session.auth.user?.email
        : undefined,
      scope: stored?.scope || (session.auth.gmailConnected ? GMAIL_COMPOSE_SCOPE : undefined),
      connectedAt: stored?.connectedAt,
      redirectUri: cfg.redirectUri,
      missingEnvVars: cfg.missingEnvVars.length > 0 ? cfg.missingEnvVars : undefined,
      invalidEnvVars: cfg.invalidEnvVars.length > 0 ? cfg.invalidEnvVars : undefined,
    };
  }

  createAuthUrl(
    returnTo?: string,
    headers?: Record<string, string | string[] | undefined>
  ): GmailAuthUrlResponse & { cookies: CookieMutation[] } {
    return this.authService.createAuthStart({
      returnTo,
      includeGmail: true,
      flow: 'gmail',
      headers,
    });
  }

  buildFrontendRedirectUrl(
    returnPath: string,
    params: Record<string, string>
  ): string {
    return this.authService.buildFrontendRedirectUrl(returnPath, params);
  }

  async handleCallback(
    headers: Record<string, string | string[] | undefined>,
    code?: string,
    state?: string,
    oauthError?: string
  ): Promise<{ redirectUrl: string; cookies: CookieMutation[] }> {
    return this.authService.handleCallback({
      headers,
      code,
      state,
      oauthError,
      defaultFlow: 'gmail',
    });
  }

  async disconnect(
    headers: Record<string, string | string[] | undefined> = {}
  ): Promise<{ disconnected: boolean; cookies: CookieMutation[] }> {
    const session = this.authService.resolveSession(headers);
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
    this.storage.clearGmailTokens(session.workspaceKey);

    const cookies: CookieMutation[] = [
      { name: GMAIL_TOKEN_COOKIE_NAME, value: '', maxAge: 0 },
    ];
    if (session.auth.user) {
      cookies.push(
        this.authService.buildSessionCookie(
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

  private async resolveAccessToken(
    headers: Record<string, string | string[] | undefined>,
    forceRefresh = false
  ): Promise<{
    accessToken: string;
    refreshedTokens?: GmailOAuthTokens;
    workspaceKey: string;
  }> {
    const cfg = this.authService.getOAuthConfig(headers);
    const session = this.authService.resolveSession(headers);
    const stored = session.gmailTokens;
    const workspaceKey = session.workspaceKey || DEFAULT_WORKSPACE_KEY;
    const legacyRefresh = process.env.GMAIL_REFRESH_TOKEN?.trim();

    if (stored && !hasGmailComposeScope(stored.scope)) {
      throw new UnauthorizedException({
        code: 'GMAIL_NOT_CONNECTED',
        message:
          'Gmail draft permission (gmail.compose) has not been granted. Connect Gmail first to create drafts.',
      });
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
      throw new UnauthorizedException({
        code: 'GMAIL_NOT_CONNECTED',
        message:
          'Sign in with Google or connect Gmail first to create drafts with PDF attachments.',
      });
    }

    if (!cfg.oauthConfigured) {
      throw new UnauthorizedException({
        code: 'GMAIL_NOT_CONNECTED',
        message: 'Google OAuth credentials are not configured on the server.',
      });
    }

    let tokenRes: globalThis.Response;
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
      throw new BadGatewayException({
        code: 'GMAIL_UPSTREAM_ERROR',
        message:
          'Unable to reach Google OAuth token endpoint to refresh Gmail access. Please try again.',
      });
    }

    const tokenData = (await tokenRes.json().catch(() => ({}))) as GoogleTokenResponse;
    if (!tokenRes.ok || !tokenData.access_token) {
      if (
        tokenData.error === 'invalid_grant' ||
        tokenRes.status === 400 ||
        tokenRes.status === 401
      ) {
        this.storage.clearGmailTokens(workspaceKey);
        throw new UnauthorizedException({
          code: 'GMAIL_REAUTH_REQUIRED',
          message:
            'Gmail authorization expired or was revoked. Please reconnect Gmail.',
        });
      }
      throw new BadRequestException(
        tokenData.error_description ||
          `Unable to refresh Gmail OAuth token (HTTP ${tokenRes.status}).`
      );
    }

    const refreshedScope = tokenData.scope || stored?.scope || GMAIL_COMPOSE_SCOPE;
    if (!hasGmailComposeScope(refreshedScope)) {
      this.storage.clearGmailTokens(workspaceKey);
      throw new UnauthorizedException({
        code: 'GMAIL_REAUTH_REQUIRED',
        message:
          'Gmail draft permission (gmail.compose) is no longer granted. Please reconnect Gmail.',
      });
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
    this.storage.saveGmailTokens(refreshedTokens, workspaceKey);

    return {
      accessToken: tokenData.access_token,
      refreshedTokens,
      workspaceKey,
    };
  }

  async createDraft(
    dto: CreateGmailDraftRequest,
    headers: Record<string, string | string[] | undefined> = {}
  ): Promise<CreateGmailDraftResponse & { cookies: CookieMutation[] }> {
    if (!dto.subject?.trim() || !dto.body?.trim()) {
      throw new BadRequestException('Email subject and body are required.');
    }

    const brand = resolveBrandConfig(process.env);
    let rawMime: string;
    try {
      rawMime = buildGmailDraftMimeMessage({
        to: dto.to,
        subject: dto.subject,
        body: dto.body,
        pdfBase64: dto.pdfBase64,
        filename: dto.filename,
        boundary: `${brand.storagePrefix}_${randomUUID().replace(/-/g, '')}`,
      });
    } catch (error) {
      throw new BadRequestException(
        error instanceof Error ? error.message : 'Invalid email or PDF attachment.'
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
        throw new BadGatewayException({
          code: 'GMAIL_UPSTREAM_ERROR',
          message: 'Unable to reach Gmail API to create draft. Please try again.',
        });
      }
    };

    let tokenInfo = await this.resolveAccessToken(headers, false);
    let draftRes = await postDraft(tokenInfo.accessToken);

    if (draftRes.status === 401) {
      tokenInfo = await this.resolveAccessToken(headers, true);
      draftRes = await postDraft(tokenInfo.accessToken);
    }

    if (!draftRes.ok) {
      if (draftRes.status === 401) {
        this.storage.clearGmailTokens(tokenInfo.workspaceKey);
        throw new UnauthorizedException({
          code: 'GMAIL_REAUTH_REQUIRED',
          message:
            'Gmail authorization expired or was revoked. Please reconnect Gmail.',
        });
      }
      if (draftRes.status === 403) {
        throw new BadRequestException(
          'Gmail draft creation was denied (HTTP 403). Confirm the gmail.compose scope was granted.'
        );
      }
      const errBody = (await draftRes.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      throw new BadRequestException(
        errBody.error?.message ||
          `Gmail Draft creation failed (HTTP ${draftRes.status}).`
      );
    }

    const draftData = (await draftRes.json()) as {
      id?: string;
      message?: { id?: string };
    };
    const draftId = draftData.id || 'created';
    const messageId = draftData.message?.id || '';

    const cookies: CookieMutation[] = tokenInfo.refreshedTokens
      ? [this.authService.buildTokenCookie(tokenInfo.workspaceKey, tokenInfo.refreshedTokens)]
      : [];

    return {
      draftId,
      messageId,
      gmailDraftUrl: buildGmailDraftUrl(messageId),
      cookies,
    };
  }
}
