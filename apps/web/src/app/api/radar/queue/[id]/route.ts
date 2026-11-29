import { NextResponse } from 'next/server';
import { removeRadarQueueItemForRequest } from '@/lib/server/radar';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return NextResponse.json(removeRadarQueueItemForRequest(req, id));
}
