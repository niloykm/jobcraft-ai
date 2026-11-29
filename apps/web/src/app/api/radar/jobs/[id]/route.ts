import type { UpdateRadarJobRequest } from '@jobcraft/shared';
import { NextResponse } from 'next/server';
import { updateRadarJobRecord } from '@/lib/server/radar';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  try {
    const body = (await req.json()) as UpdateRadarJobRequest;
    const job = updateRadarJobRecord(req, id, body);
    return NextResponse.json(job);
  } catch (error) {
    return NextResponse.json(
      {
        message:
          error instanceof Error
            ? error.message
            : 'Unable to update radar job record.',
      },
      { status: 400 }
    );
  }
}
