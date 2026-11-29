import { NextResponse } from 'next/server';
import { applyCookieMutations } from '@/lib/server/auth';
import {
  createGmailAuthUrl,
  getRequestOrigin,
  GmailApiError,
} from '@/lib/server/gmail';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const origin = getRequestOrigin(req);
  try {
    const { searchParams } = new URL(req.url);
    const returnTo = searchParams.get('returnTo') ?? undefined;
    const result = createGmailAuthUrl(returnTo, origin);
    const res = NextResponse.json({ url: result.url, state: result.state });
    applyCookieMutations(res, origin, result.cookies);
    return res;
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
