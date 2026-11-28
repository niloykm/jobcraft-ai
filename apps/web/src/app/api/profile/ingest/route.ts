import type { IngestProfileRequest } from '@jobcraft/shared';
import { NextResponse } from 'next/server';
import { enforceEntitlement } from '@/lib/server/entitlements';
import { ingestCandidateProfile } from '@/lib/server/profile';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const denied = await enforceEntitlement(req, 'profile_ingest');
  if (denied) return denied;

  try {
    const body = (await req.json()) as IngestProfileRequest;
    const result = await ingestCandidateProfile(body);
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      { message: error instanceof Error ? error.message : 'Unable to ingest profile.' },
      { status: 400 }
    );
  }
}
