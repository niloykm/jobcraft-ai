import { NextResponse } from 'next/server';
import { enqueueRadarItemForRequest } from '@/lib/server/radar';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      kind?: 'jd' | 'url';
      label?: string;
      sourceUrl?: string;
      pastedText?: string;
    };
    const queue = enqueueRadarItemForRequest(req, {
      kind: body.kind === 'url' ? 'url' : 'jd',
      label: body.label,
      sourceUrl: body.sourceUrl,
      pastedText: body.pastedText,
    });
    return NextResponse.json({ queue });
  } catch (error) {
    return NextResponse.json(
      {
        message:
          error instanceof Error
            ? error.message
            : 'Unable to add item to radar queue.',
      },
      { status: 400 }
    );
  }
}
