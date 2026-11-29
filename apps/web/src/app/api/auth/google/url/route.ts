import { NextResponse } from 'next/server';
import {
  applyCookieMutations,
  createGoogleAuthStart,
  getRequestOrigin,
  GmailApiError,
} from '@/lib/server/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const origin = getRequestOrigin(req);
  try {
    const { searchParams } = new URL(req.url);
    const returnTo = searchParams.get('returnTo') ?? '/';
    const includeGmail = searchParams.get('includeGmail') !== 'false';
    const result = createGoogleAuthStart({
      returnTo,
      includeGmail,
      flow: 'signin',
      requestOrigin: origin,
    });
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
            : 'Unable to initialize Google sign-in.',
      },
      { status: 400 }
    );
  }
}
