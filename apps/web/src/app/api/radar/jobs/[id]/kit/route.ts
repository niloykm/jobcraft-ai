import type { CandidateProfile, RadarJobRecord } from '@jobcraft/shared';
import { NextResponse } from 'next/server';
import {
  applyCookieMutations,
  getRequestOrigin,
  resolveRequestSession,
} from '@/lib/server/auth';
import {
  enforcePacketGenerationGate,
  recordEntitlementUsage,
} from '@/lib/server/entitlements';
import { generateKitForRadarJob } from '@/lib/server/radar';
import { getStoredApplications } from '@/lib/server/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const { workspaceKey } = resolveRequestSession(req);
  const denied = await enforcePacketGenerationGate(req, {
    currentPacketCount: getStoredApplications(workspaceKey).length,
    jobId: id,
  });
  if (denied) return denied;

  const origin = getRequestOrigin(req);
  try {
    const body = (await req.json().catch(() => ({}))) as {
      job?: RadarJobRecord;
      profile?: CandidateProfile;
      createGmailDraft?: boolean;
    };
    const { job, packet, cookies } = await generateKitForRadarJob(req, id, body);
    await recordEntitlementUsage(req, 'packet_generate', {
      radarJobId: id,
      packetId: packet.id,
    });
    const res = NextResponse.json(
      { job, packet },
      { headers: { 'Cache-Control': 'no-store' } }
    );
    applyCookieMutations(res, origin, cookies);
    return res;
  } catch (error) {
    return NextResponse.json(
      {
        message:
          error instanceof Error
            ? error.message
            : 'Unable to generate kit for this job.',
      },
      { status: 400 }
    );
  }
}
