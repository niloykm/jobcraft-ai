import { NextResponse } from 'next/server';
import { resolveRequestSession } from '@/lib/server/auth';
import { getStoredApplications } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const { workspaceKey } = resolveRequestSession(req);
  return NextResponse.json({ applications: getStoredApplications(workspaceKey) });
}
