import { NextResponse } from 'next/server';
import {
  applyCookieMutations,
  getRequestOrigin,
  signOutGoogleSession,
} from '@/lib/server/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const origin = getRequestOrigin(req);
  const result = await signOutGoogleSession(req);
  const res = NextResponse.json(
    { signedOut: result.signedOut },
    { headers: { 'Cache-Control': 'no-store' } }
  );
  applyCookieMutations(res, origin, result.cookies);
  return res;
}
