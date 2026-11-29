import { Controller, Get, Headers, Res } from '@nestjs/common';
import {
  resolveAuthSessionSecretStatus,
  resolveBrandConfig,
  resolveOtpDeliveryMode,
  type HealthResponse,
} from '@jobcraft/shared';
import type { Response } from 'express';
import { AuthService } from '../auth/auth.service';
import { getSmtpConfig } from '../auth/mailer';
import { getApiEntitlementMode } from '../common/entitlements';
import { GmailService } from '../gmail/gmail.service';

@Controller('health')
export class HealthController {
  constructor(
    private readonly gmailService: GmailService,
    private readonly authService: AuthService
  ) {}

  @Get()
  getHealth(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Res({ passthrough: true }) res: Response
  ): HealthResponse {
    res.setHeader('Cache-Control', 'no-store');
    const brand = resolveBrandConfig(process.env);
    const gmailStatus = this.gmailService.getStatus(headers);
    const smtpCfg = getSmtpConfig();
    const otpDeliveryMode = resolveOtpDeliveryMode(process.env, {
      smtpConfigured: smtpCfg.smtpConfigured,
      requestOrigin: this.authService.getRequestHostOrigin(headers),
    });
    const secretStatus = resolveAuthSessionSecretStatus(process.env);
    return {
      status: 'ok',
      brandName: brand.productName,
      entitlementMode: getApiEntitlementMode(),
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      extractionModel:
        process.env.GEMINI_EXTRACTION_MODEL?.trim() || 'gemini-2.5-flash',
      generationModel:
        process.env.GEMINI_GENERATION_MODEL?.trim() || 'gemini-2.5-pro',
      radarModel:
        process.env.GEMINI_RADAR_MODEL?.trim() || 'gemini-4-hydrogen',
      githubTokenConfigured: Boolean(process.env.GITHUB_TOKEN?.trim()),
      gmailConfigured: gmailStatus.connected,
      gmailOauthConfigured: gmailStatus.oauthConfigured,
      gmailConnected: gmailStatus.connected,
      googleAuthConfigured: gmailStatus.oauthConfigured,
      emailOtpEnabled: otpDeliveryMode !== 'unconfigured',
      smtpConfigured: smtpCfg.smtpConfigured,
      otpDeliveryMode,
      sessionSecretConfigured: secretStatus.configured,
      missingGoogleEnvVars: gmailStatus.missingEnvVars,
      invalidGoogleEnvVars: gmailStatus.invalidEnvVars,
      missingSmtpEnvVars:
        smtpCfg.missingEnvVars.length > 0 ? smtpCfg.missingEnvVars : undefined,
      invalidSmtpEnvVars:
        smtpCfg.invalidEnvVars.length > 0 ? smtpCfg.invalidEnvVars : undefined,
      timestamp: new Date().toISOString(),
    };
  }
}
