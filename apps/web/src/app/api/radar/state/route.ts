import { NextResponse } from 'next/server';
import { getRadarState } from '@/lib/server/radar';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  return NextResponse.json(getRadarState(req));
}
