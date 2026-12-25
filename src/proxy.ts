import { NextResponse, type NextRequest } from "next/server";

/**
 * Optional site-wide password. Kiln Studio has no user accounts: projects live
 * in each visitor's browser, but AI calls spend the operator's provider
 * credits. When the studio is deployed publicly, set
 *   STUDIO_BASIC_AUTH=username:a-long-password
 * and the browser will ask for those credentials before anything loads.
 * Unset (the default for local use), the proxy does nothing.
 */
export function proxy(request: NextRequest) {
  const expected = process.env.STUDIO_BASIC_AUTH?.trim();
  if (!expected) return NextResponse.next();

  const header = request.headers.get("authorization") ?? "";
  if (header.startsWith("Basic ")) {
    let decoded = "";
    try {
      decoded = atob(header.slice(6));
    } catch {
      /* fall through to challenge */
    }
    if (timingSafeEqual(decoded, expected)) return NextResponse.next();
  }

  return new NextResponse("Authentication required.", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="Kiln Studio", charset="UTF-8"' },
  });
}

function timingSafeEqual(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg).*)"],
};
