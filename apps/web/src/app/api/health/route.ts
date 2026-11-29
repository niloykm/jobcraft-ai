import { resolveBrandConfig, type HealthResponse } from '@jobcraft/shared';
import { NextResponse } from 'next/server';
import { getEntitlementMode } from '@/lib/server/entitlements';
import { getGmailConnectionStatus } from '@/lib/server/gmail';
import { getSmtpConfig } from '@/lib/server/mailer';

export const dynamic = 'force-dynamic';

export async function GET(req: Request): Promise<NextResponse<HealthResponse>> {
  const brand = resolveBrandConfig(process.env);
  const gmailStatus = getGmailConnectionStatus(req);
  const smtpCfg = getSmtpConfig();
  return NextResponse.json({
    status: 'ok',
    brandName: brand.productName,
    entitlementMode: getEntitlementMode(),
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
  });
}
