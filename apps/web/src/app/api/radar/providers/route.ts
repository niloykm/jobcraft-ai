import { listJobSearchProviderStatus } from '@jobcraft/shared';
import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json(
    { providers: listJobSearchProviderStatus(process.env) },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
