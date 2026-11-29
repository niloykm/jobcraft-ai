import { NextResponse } from 'next/server';
import { markRadarNotificationsRead } from '@/lib/server/radar';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as { ids?: string[] };
    const notifications = markRadarNotificationsRead(req, body.ids);
    return NextResponse.json({ notifications });
  } catch (error) {
    return NextResponse.json(
      {
        message:
          error instanceof Error
            ? error.message
            : 'Unable to update notification status.',
      },
      { status: 400 }
    );
  }
}
