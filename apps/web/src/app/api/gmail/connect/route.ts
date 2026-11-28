import { NextResponse } from 'next/server';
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
    const { url } = createGmailAuthUrl(returnTo, origin);
    return NextResponse.redirect(url);
  } catch (error) {
    const reason =
      error instanceof Error ? error.message : 'Google OAuth is not configured.';
    return NextResponse.redirect(
      buildFrontendRedirectUrl(
        returnTo || '/packets',
        { gmail: 'error', reason },
        origin
      )
    );
  }
}
