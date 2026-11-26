import { NextResponse } from 'next/server';
import { getStoredApplications } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({ applications: getStoredApplications() });
}
