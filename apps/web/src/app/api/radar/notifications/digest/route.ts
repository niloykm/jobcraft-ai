import type {
  CandidateProfile,
  RadarJobRecord,
  RadarNotification,
} from '@jobcraft/shared';
import { NextResponse } from 'next/server';
import { applyCookieMutations, getRequestOrigin } from '@/lib/server/auth';
import { createHighMatchDigest } from '@/lib/server/radar';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const origin = getRequestOrigin(req);
  try {
    const body = (await req.json().catch(() => ({}))) as {
      jobs?: RadarJobRecord[];
      notifications?: RadarNotification[];
      profile?: CandidateProfile;
    };
    const { digest, cookies } = await createHighMatchDigest(req, body);
    const res = NextResponse.json(digest);
    applyCookieMutations(res, origin, cookies);
    return res;
  } catch (error) {
    return NextResponse.json(
      {
        message:
          error instanceof Error
            ? error.message
            : 'Unable to build high-match digest.',
      },
      { status: 400 }
    );
  }
}
