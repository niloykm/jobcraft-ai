import { randomBytes, randomUUID } from 'crypto';
import {
  BadRequestException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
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
import { StorageService } from '../storage/storage.service';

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

@Injectable()
export class GmailService {
  constructor(private readonly storage: StorageService) {}

  getFrontendOrigin(): string {
    const explicit = process.env.FRONTEND_URL?.trim();
    if (explicit) return explicit.replace(/\/$/, '');
    const corsFirst = process.env.CORS_ORIGIN?.split(',')[0]?.trim();
    if (corsFirst) return corsFirst.replace(/\/$/, '');
    return 'http://localhost:3000';
  }

  private getOAuthConfig(): OAuthConfig {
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
      `http://localhost:${port}/api/gmail/callback`;

    const missingEnvVars: string[] = [];
    if (!clientId) missingEnvVars.push('GOOGLE_CLIENT_ID');
    if (!clientSecret) missingEnvVars.push('GOOGLE_CLIENT_SECRET');
    if (!redirectUri) missingEnvVars.push('GOOGLE_REDIRECT_URI');

    return { clientId, clientSecret, redirectUri, missingEnvVars };
  }

  getStatus(): GmailConnectionStatus {
    const cfg = this.getOAuthConfig();
    const oauthConfigured = Boolean(cfg.clientId && cfg.clientSecret);
    const stored = this.storage.getGmailTokens();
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

  createAuthUrl(returnTo?: string): GmailAuthUrlResponse {
    const cfg = this.getOAuthConfig();
    if (!cfg.clientId || !cfg.clientSecret) {
      throw new BadRequestException(
        `Google OAuth is not configured (${cfg.missingEnvVars.join(', ')} missing). Configure GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and GOOGLE_REDIRECT_URI.`
      );
    }

    const state = randomBytes(24).toString('hex');
    const safeReturnTo = isValidSafeReturnPath(returnTo);
    this.storage.saveGmailOAuthState(state, safeReturnTo);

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

  async handleCallback(
    code?: string,
    state?: string,
    oauthError?: string
  ): Promise<{ redirectUrl: string }> {
    if (oauthError) {
      return {
        redirectUrl: this.buildFrontendRedirectUrl('/packets', {
          gmail: 'error',
          reason:
            oauthError === 'access_denied'
              ? 'Google authorization was cancelled.'
              : `Google OAuth error: ${oauthError}`,
        }),
      };
    }

    if (!code || !state) {
      return {
        redirectUrl: this.buildFrontendRedirectUrl('/packets', {
          gmail: 'error',
          reason: 'Missing OAuth authorization code or state.',
        }),
      };
    }

    const consumed = this.storage.consumeGmailOAuthState(state);
    if (!consumed) {
      return {
        redirectUrl: this.buildFrontendRedirectUrl('/packets', {
          gmail: 'error',
          reason: 'Invalid or expired OAuth session. Please try connecting again.',
        }),
      };
    }

    const cfg = this.getOAuthConfig();
    if (!cfg.clientId || !cfg.clientSecret) {
      return {
        redirectUrl: this.buildFrontendRedirectUrl(consumed.returnTo, {
          gmail: 'error',
          reason: 'Google OAuth credentials are missing on the server.',
        }),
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
        redirectUrl: this.buildFrontendRedirectUrl(consumed.returnTo, {
          gmail: 'error',
          reason:
            tokenData.error_description ||
            tokenData.error ||
            `Unable to exchange OAuth code (HTTP ${tokenRes.status}).`,
        }),
      };
    }

    const existing = this.storage.getGmailTokens();
    const expiryDate =
      typeof tokenData.expires_in === 'number'
        ? Date.now() + tokenData.expires_in * 1000
        : undefined;

    this.storage.saveGmailTokens({
      accessToken: tokenData.access_token,
      refreshToken: tokenData.refresh_token || existing?.refreshToken,
      expiryDate,
      scope: tokenData.scope || GMAIL_COMPOSE_SCOPE,
      connectedAt: new Date().toISOString(),
    });

    return {
      redirectUrl: this.buildFrontendRedirectUrl(consumed.returnTo, {
        gmail: 'connected',
      }),
    };
  }

  async disconnect(): Promise<{ disconnected: boolean }> {
    const stored = this.storage.getGmailTokens();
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
    this.storage.clearGmailTokens();
    return { disconnected: true };
  }

  private async resolveAccessToken(forceRefresh = false): Promise<string> {
    const cfg = this.getOAuthConfig();
    const stored = this.storage.getGmailTokens();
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
      throw new UnauthorizedException({
        code: 'GMAIL_NOT_CONNECTED',
        message:
          'Connect your Gmail account first to create drafts with PDF attachments.',
      });
    }

    if (!cfg.clientId || !cfg.clientSecret) {
      throw new UnauthorizedException({
        code: 'GMAIL_NOT_CONNECTED',
        message: 'Google OAuth credentials are not configured on the server.',
      });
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
        this.storage.clearGmailTokens();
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

    const expiryDate =
      typeof tokenData.expires_in === 'number'
        ? Date.now() + tokenData.expires_in * 1000
        : undefined;

    this.storage.saveGmailTokens({
      accessToken: tokenData.access_token,
      refreshToken: tokenData.refresh_token || refreshToken,
      expiryDate,
      scope: tokenData.scope || stored?.scope || GMAIL_COMPOSE_SCOPE,
      connectedAt: stored?.connectedAt || new Date().toISOString(),
    });

    return tokenData.access_token;
  }

  async createDraft(
    dto: CreateGmailDraftRequest
  ): Promise<CreateGmailDraftResponse> {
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

    let accessToken = await this.resolveAccessToken(false);
    let draftRes = await postDraft(accessToken);

    if (draftRes.status === 401) {
      accessToken = await this.resolveAccessToken(true);
      draftRes = await postDraft(accessToken);
    }

    if (!draftRes.ok) {
      if (draftRes.status === 401) {
        this.storage.clearGmailTokens();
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

    return {
      draftId,
      messageId,
      gmailDraftUrl: buildGmailDraftUrl(messageId),
    };
  }
}
