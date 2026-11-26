import { NextResponse } from 'next/server';
import { getStoredProfile } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({ profile: getStoredProfile() });
}
