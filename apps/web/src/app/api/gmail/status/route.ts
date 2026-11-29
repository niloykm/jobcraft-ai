import { NextResponse } from 'next/server';
import { getGmailConnectionStatus } from '@/lib/server/gmail';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  return NextResponse.json(getGmailConnectionStatus(req), {
    headers: { 'Cache-Control': 'no-store' },
  });
}
