import { Controller, Get, Headers } from '@nestjs/common';
import { resolveBrandConfig, type HealthResponse } from '@jobcraft/shared';
import { getSmtpConfig } from '../auth/mailer';
import { getApiEntitlementMode } from '../common/entitlements';
import { GmailService } from '../gmail/gmail.service';

@Controller('health')
export class HealthController {
  constructor(private readonly gmailService: GmailService) {}

  @Get()
  getHealth(
    @Headers() headers: Record<string, string | string[] | undefined>
  ): HealthResponse {
    const brand = resolveBrandConfig(process.env);
    const gmailStatus = this.gmailService.getStatus(headers);
    const smtpCfg = getSmtpConfig();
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
      emailOtpEnabled: true,
      smtpConfigured: smtpCfg.smtpConfigured,
      timestamp: new Date().toISOString(),
    };
  }
}
