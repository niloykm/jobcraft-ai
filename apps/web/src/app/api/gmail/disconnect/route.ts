import { NextResponse } from 'next/server';
import { applyCookieMutations, getRequestOrigin } from '@/lib/server/auth';
import { disconnectGmailAccount } from '@/lib/server/gmail';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const origin = getRequestOrigin(req);
  const result = await disconnectGmailAccount(req);
  const res = NextResponse.json({ disconnected: result.disconnected });
  applyCookieMutations(res, origin, result.cookies);
  return res;
}
