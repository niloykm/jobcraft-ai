import { NextResponse } from 'next/server';
import { applyCookieMutations } from '@/lib/server/auth';
import {
  buildFrontendRedirectUrl,
  createGmailAuthUrl,
  getRequestOrigin,
} from '@/lib/server/gmail';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const origin = getRequestOrigin(req);
  const { searchParams } = new URL(req.url);
  const returnTo = searchParams.get('returnTo') ?? undefined;

  try {
    const result = createGmailAuthUrl(returnTo, origin);
    const res = NextResponse.redirect(result.url);
    res.headers.set('Cache-Control', 'no-store');
    applyCookieMutations(res, origin, result.cookies);
    return res;
  } catch (error) {
    const reason =
      error instanceof Error ? error.message : 'Google OAuth is not configured.';
    const res = NextResponse.redirect(
      buildFrontendRedirectUrl(
        returnTo || '/packets',
        { gmail: 'error', reason },
        origin
      )
    );
    res.headers.set('Cache-Control', 'no-store');
    return res;
  }
}
