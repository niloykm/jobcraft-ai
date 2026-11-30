import type { RadarScanRequest } from '@jobcraft/shared';
import { NextResponse } from 'next/server';
import { applyCookieMutations, getRequestOrigin } from '@/lib/server/auth';
import { enforceEntitlement, recordEntitlementUsage } from '@/lib/server/entitlements';
import { runRadarScan } from '@/lib/server/radar';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const denied = await enforceEntitlement(req, 'radar_scan');
  if (denied) return denied;

  const origin = getRequestOrigin(req);
  try {
    const body = (await req.json().catch(() => ({}))) as RadarScanRequest;
    const { response, cookies } = await runRadarScan(req, body);
    await recordEntitlementUsage(req, 'radar_scan', {
      evaluated: response.summary.totalEvaluated,
      cached: response.summary.cachedScoresReused ?? 0,
    });
    const res = NextResponse.json(response, {
      headers: { 'Cache-Control': 'no-store' },
    });
    applyCookieMutations(res, origin, cookies);
    return res;
  } catch (error) {
    return NextResponse.json(
      {
        message:
          error instanceof Error
            ? error.message
            : 'Unable to scan eligible jobs right now.',
      },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
