import type { GenerateApplicationRequest } from '@jobcraft/shared';
import { NextResponse } from 'next/server';
import { generateApplicationPacket } from '@/lib/server/applications';
import { resolveRequestSession } from '@/lib/server/auth';
import { enforcePacketGenerationGate, recordEntitlementUsage } from '@/lib/server/entitlements';
import { getStoredApplications } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const { workspaceKey } = resolveRequestSession(req);
    const body = (await req.json()) as GenerateApplicationRequest;
    const denied = await enforcePacketGenerationGate(req, {
      currentPacketCount: getStoredApplications(workspaceKey).length,
      jobId: body.jobId ?? body.job?.id,
    });
    if (denied) return denied;

    const packet = await generateApplicationPacket(body, workspaceKey);
    await recordEntitlementUsage(req, 'packet_generate', { packetId: packet.id });
    return NextResponse.json(packet, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    return NextResponse.json(
      {
        message:
          error instanceof Error
            ? error.message
            : 'Unable to generate application packet.',
      },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
