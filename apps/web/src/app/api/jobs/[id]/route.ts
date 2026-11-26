import { NextResponse } from 'next/server';
import { deleteStoredJob } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  deleteStoredJob(id);
  return NextResponse.json({ deleted: true, id });
}
