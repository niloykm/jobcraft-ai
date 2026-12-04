import { NextResponse } from 'next/server';
import {
  applyCookieMutations,
  createGuestWorkspaceCookieMutation,
  getRequestOrigin,
  GUEST_WORKSPACE_COOKIE_NAME,
  isValidGuestWorkspaceId,
  parseRequestCookies,
  resolveRequestSession,
  SESSION_COOKIE_NAME,
} from '@/lib/server/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const session = resolveRequestSession(req);
  const res = NextResponse.json(session.auth, {
    headers: { 'Cache-Control': 'no-store' },
  });

  const cookies = parseRequestCookies(req);
  const hasSessionCookie = Boolean(cookies[SESSION_COOKIE_NAME]);
  const hasGuestCookie = isValidGuestWorkspaceId(
    cookies[GUEST_WORKSPACE_COOKIE_NAME]
  );
  if (!hasSessionCookie && !hasGuestCookie) {
    applyCookieMutations(res, getRequestOrigin(req), [
      createGuestWorkspaceCookieMutation(),
    ]);
  }

  return res;
}
