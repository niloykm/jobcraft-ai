import { NextResponse } from 'next/server';
import { resolveRequestSession } from '@/lib/server/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const session = resolveRequestSession(req);
  return NextResponse.json(session.auth, {
    headers: { 'Cache-Control': 'no-store' },
  });
}
