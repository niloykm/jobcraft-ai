import { NextResponse } from 'next/server';
import {
  createGmailAuthUrl,
  getRequestOrigin,
  GmailApiError,
} from '@/lib/server/gmail';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const returnTo = searchParams.get('returnTo') ?? undefined;
    return NextResponse.json(createGmailAuthUrl(returnTo, getRequestOrigin(req)));
  } catch (error) {
    if (error instanceof GmailApiError) {
      return NextResponse.json(
        { message: error.message, code: error.code },
        { status: error.statusCode }
      );
    }
    return NextResponse.json(
      {
        message:
          error instanceof Error
            ? error.message
            : 'Unable to initialize Gmail OAuth.',
      },
      { status: 400 }
    );
  }
}
