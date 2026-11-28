import type { GenerateApplicationRequest } from '@jobcraft/shared';
import { NextResponse } from 'next/server';
import { generateApplicationPacket } from '@/lib/server/applications';
import { enforceEntitlement } from '@/lib/server/entitlements';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const denied = await enforceEntitlement(req, 'packet_generate');
  if (denied) return denied;

  try {
    const body = (await req.json()) as GenerateApplicationRequest;
    const packet = await generateApplicationPacket(body);
    return NextResponse.json(packet);
  } catch (error) {
    return NextResponse.json(
      {
        message:
          error instanceof Error
            ? error.message
            : 'Unable to generate application packet.',
      },
      { status: 400 }
    );
  }
}
