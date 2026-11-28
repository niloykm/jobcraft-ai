import { NextResponse } from 'next/server';
import { clearStoredProfile, getStoredProfile } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({ profile: getStoredProfile() });
}

export async function DELETE() {
  clearStoredProfile();
  return NextResponse.json({ cleared: true });
}
