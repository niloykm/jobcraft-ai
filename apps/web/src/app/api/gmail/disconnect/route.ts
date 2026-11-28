import { NextResponse } from 'next/server';
import { disconnectGmailAccount } from '@/lib/server/gmail';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST() {
  return NextResponse.json(await disconnectGmailAccount());
}
