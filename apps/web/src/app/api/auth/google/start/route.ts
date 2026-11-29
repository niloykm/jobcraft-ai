import { NextResponse } from 'next/server';
import {
  applyCookieMutations,
  buildFrontendRedirectUrl,
  createGoogleAuthStart,
  getRequestOrigin,
} from '@/lib/server/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const origin = getRequestOrigin(req);
  const { searchParams } = new URL(req.url);
  const returnTo = searchParams.get('returnTo') ?? '/';
  const includeGmail = searchParams.get('includeGmail') !== 'false';

  try {
    const result = createGoogleAuthStart({
      returnTo,
      includeGmail,
      flow: 'signin',
      requestOrigin: origin,
    });
    const res = NextResponse.redirect(result.url);
    res.headers.set('Cache-Control', 'no-store');
    applyCookieMutations(res, origin, result.cookies);
    return res;
  } catch (error) {
    const reason =
      error instanceof Error
        ? error.message
        : 'Google OAuth is not configured.';
    const res = NextResponse.redirect(
      buildFrontendRedirectUrl(
        returnTo || '/',
        { auth: 'error', reason },
        origin
      )
    );
    res.headers.set('Cache-Control', 'no-store');
    return res;
  }
}
