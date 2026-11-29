import type { RadarPreferences } from '@jobcraft/shared';
import { NextResponse } from 'next/server';
import { updateRadarPreferencesForRequest } from '@/lib/server/radar';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PUT(req: Request) {
  try {
    const body = (await req.json()) as Partial<RadarPreferences>;
    const preferences = updateRadarPreferencesForRequest(req, body);
    return NextResponse.json({ preferences });
  } catch (error) {
    return NextResponse.json(
      {
        message:
          error instanceof Error
            ? error.message
            : 'Unable to update radar preferences.',
      },
      { status: 400 }
    );
  }
}
