import type { RadarScanRequest } from '@jobcraft/shared';
import { NextResponse } from 'next/server';
import { applyCookieMutations, getRequestOrigin } from '@/lib/server/auth';
import { enforceEntitlement } from '@/lib/server/entitlements';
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
    const res = NextResponse.json(response);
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
      { status: 400 }
    );
  }
}
