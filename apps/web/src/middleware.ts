import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE_NAME } from "@/lib/api/cookies";

const PROTECTED_PREFIXES = ["/driver", "/admin", "/change-password"];

/**
 * Convenience-only UI route guard.
 * Checks only for session cookie presence; every API route and server action
 * validates the session independently via resolveSession().
 */
export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isProtected = PROTECTED_PREFIXES.some((prefix) => pathname.startsWith(prefix));
  if (!isProtected) {
    return NextResponse.next();
  }

  const hasCookie = Boolean(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!hasCookie) {
    const loginUrl = new URL("/login", request.url);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/driver/:path*", "/admin/:path*", "/change-password/:path*"],
};
