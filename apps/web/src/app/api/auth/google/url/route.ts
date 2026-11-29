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
    const res = NextResponse.json(
      { url: result.url, state: result.state },
      { headers: { 'Cache-Control': 'no-store' } }
    );
    applyCookieMutations(res, origin, result.cookies);
    return res;
  } catch (error) {
    if (error instanceof GmailApiError) {
      return NextResponse.json(
        {
          message: error.message,
          code: error.code,
          missingEnvVars: error.missingEnvVars,
          invalidEnvVars: error.invalidEnvVars,
        },
        { status: error.statusCode, headers: { 'Cache-Control': 'no-store' } }
      );
    }
    return NextResponse.json(
      {
        message:
          error instanceof Error
            ? error.message
            : 'Unable to initialize Google sign-in.',
      },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
