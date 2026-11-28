import type { CandidateProfile, JobIntakeRequest } from '@jobcraft/shared';
import { NextResponse } from 'next/server';
import { enforceEntitlement } from '@/lib/server/entitlements';
import { processJobIntake } from '@/lib/server/jobs';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const denied = await enforceEntitlement(req, 'job_intake');
  if (denied) return denied;

  try {
    const body = (await req.json()) as JobIntakeRequest & {
      profile?: CandidateProfile | null;
    };
    const parsed = await processJobIntake(body);
    return NextResponse.json(parsed);
  } catch (error) {
    return NextResponse.json(
      { message: error instanceof Error ? error.message : 'Unable to parse job intake.' },
      { status: 400 }
    );
  }
}
