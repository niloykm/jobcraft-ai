import { resolveBrandConfig, type HealthResponse } from '@jobcraft/shared';
import { NextResponse } from 'next/server';
import { getEntitlementMode } from '@/lib/server/entitlements';

export const dynamic = 'force-dynamic';

export async function GET(): Promise<NextResponse<HealthResponse>> {
  const brand = resolveBrandConfig(process.env);
  return NextResponse.json({
    status: 'ok',
    brandName: brand.productName,
    entitlementMode: getEntitlementMode(),
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    extractionModel:
      process.env.GEMINI_EXTRACTION_MODEL?.trim() || 'gemini-2.5-flash',
    generationModel:
      process.env.GEMINI_GENERATION_MODEL?.trim() || 'gemini-2.5-pro',
    githubTokenConfigured: Boolean(process.env.GITHUB_TOKEN?.trim()),
    gmailConfigured: Boolean(
      process.env.GMAIL_CLIENT_ID?.trim() &&
        process.env.GMAIL_CLIENT_SECRET?.trim() &&
        process.env.GMAIL_REFRESH_TOKEN?.trim()
    ),
    timestamp: new Date().toISOString(),
  });
}
