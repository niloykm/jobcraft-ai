import { NextResponse } from 'next/server';
import {
  applyCookieMutations,
  getRequestOrigin,
  handleGoogleOAuthCallback,
} from '@/lib/server/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const origin = getRequestOrigin(req);
  const { searchParams } = new URL(req.url);
  const code = searchParams.get('code') ?? undefined;
  const state = searchParams.get('state') ?? undefined;
  const oauthError = searchParams.get('error') ?? undefined;

  const { redirectUrl, cookies } = await handleGoogleOAuthCallback({
    req,
    code,
    state,
    oauthError,
    requestOrigin: origin,
    defaultFlow: 'signin',
  });
  const res = NextResponse.redirect(redirectUrl);
  res.headers.set('Cache-Control', 'no-store');
  applyCookieMutations(res, origin, cookies);
  return res;
}
