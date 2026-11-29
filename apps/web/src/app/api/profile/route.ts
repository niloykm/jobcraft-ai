import { NextResponse } from 'next/server';
import { resolveRequestSession } from '@/lib/server/auth';
import { clearStoredProfile, getStoredProfile } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const { workspaceKey } = resolveRequestSession(req);
  return NextResponse.json({ profile: getStoredProfile(workspaceKey) });
}

export async function DELETE(req: Request) {
  const { workspaceKey } = resolveRequestSession(req);
  clearStoredProfile(workspaceKey);
  return NextResponse.json({ cleared: true });
}
