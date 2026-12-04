import { NextResponse, type NextRequest } from 'next/server';

const SESSION_COOKIE_NAME = 'jc_session';
const GUEST_WORKSPACE_COOKIE_NAME = 'jc_guest_ws';
const GUEST_WORKSPACE_ID_RE = /^[a-f0-9]{32}$/;
const GUEST_COOKIE_TTL_SECONDS = 30 * 24 * 60 * 60;

function generateGuestWorkspaceId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function isHttpsRequest(request: NextRequest): boolean {
  const fwdProto = request.headers
    .get('x-forwarded-proto')
    ?.split(',')[0]
    ?.trim()
    .toLowerCase();
  if (fwdProto === 'https') return true;
  if (fwdProto === 'http') return false;
  return request.nextUrl.protocol === 'https:';
}

export function middleware(request: NextRequest) {
  const hasSession = Boolean(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  const existingGuest = request.cookies
    .get(GUEST_WORKSPACE_COOKIE_NAME)
    ?.value?.trim();
  const hasValidGuest = Boolean(
    existingGuest && GUEST_WORKSPACE_ID_RE.test(existingGuest)
  );

  if (hasSession || hasValidGuest) {
    return NextResponse.next();
  }

  const guestId = generateGuestWorkspaceId();
  const requestHeaders = new Headers(request.headers);
  const existingCookieHeader = requestHeaders.get('cookie');
  const appendedCookie = `${GUEST_WORKSPACE_COOKIE_NAME}=${guestId}`;
  requestHeaders.set(
    'cookie',
    existingCookieHeader
      ? `${existingCookieHeader}; ${appendedCookie}`
      : appendedCookie
  );

  const response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });

  response.cookies.set(GUEST_WORKSPACE_COOKIE_NAME, guestId, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: isHttpsRequest(request),
    maxAge: GUEST_COOKIE_TTL_SECONDS,
  });

  return response;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon\\.ico|icon\\.svg|apple-icon|opengraph-image|twitter-image).*)',
  ],
};
