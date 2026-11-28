import { NextResponse } from 'next/server';
import { getRequestOrigin, handleGmailCallback } from '@/lib/server/gmail';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const origin = getRequestOrigin(req);
  const { searchParams } = new URL(req.url);
  const code = searchParams.get('code') ?? undefined;
  const state = searchParams.get('state') ?? undefined;
  const oauthError = searchParams.get('error') ?? undefined;

  const { redirectUrl } = await handleGmailCallback(
    code,
    state,
    oauthError,
    origin
  );
  return NextResponse.redirect(redirectUrl);
}
