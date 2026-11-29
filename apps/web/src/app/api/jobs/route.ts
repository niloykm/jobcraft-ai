import { NextResponse } from 'next/server';
import { resolveRequestSession } from '@/lib/server/auth';
import { getStoredJobs } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const { workspaceKey } = resolveRequestSession(req);
  return NextResponse.json({ jobs: getStoredJobs(workspaceKey) });
}
