import { NextResponse, type NextRequest } from "next/server";

/**
 * Next 16 proxy (formerly middleware). Transport-level concerns only: a request
 * id, one structured access line and security headers. It must never import
 * `lib/db` or do auth — those belong to pages, actions and route handlers.
 */

const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

export function proxy(request: NextRequest) {
  const id = crypto.randomUUID();
  const { pathname, search } = request.nextUrl;

  const headers = new Headers(request.headers);
  headers.set("x-request-id", id);

  const response = NextResponse.next({ request: { headers } });
  response.headers.set("x-request-id", id);
  response.headers.set("x-content-type-options", "nosniff");
  response.headers.set("referrer-policy", "strict-origin-when-cross-origin");
  response.headers.set("permissions-policy", "camera=(), microphone=(self), geolocation=(), payment=()");
  response.headers.set("x-frame-options", "DENY");
  response.headers.set("cross-origin-opener-policy", "same-origin");
  response.headers.set("content-security-policy-report-only", CSP);
  if (process.env.NODE_ENV === "production")
    response.headers.set("strict-transport-security", "max-age=31536000; includeSubDomains");

  // Response status is not known here; `/api/*` route handlers log their own
  // outcome. This line is the page/API access record.
  console.log(JSON.stringify({ at: new Date().toISOString(), level: 30, requestId: id, method: request.method, path: pathname + search }));
  return response;
}

export const config = {
  // Everything except framework assets, the favicon and public files (which all
  // carry a dot, e.g. /thyroid/thyroid-loop.webm).
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\..*).*)"],
};
