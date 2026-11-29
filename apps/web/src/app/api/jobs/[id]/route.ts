import { NextResponse } from 'next/server';
import { resolveRequestSession } from '@/lib/server/auth';
import { deleteStoredJob } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const { workspaceKey } = resolveRequestSession(req);
  deleteStoredJob(id, workspaceKey);
  return NextResponse.json({ deleted: true, id });
}
