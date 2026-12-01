export interface SecurityHeaderEntry {
  key: string;
  value: string;
}

/**
 * Build strict HTTP security headers for Next.js responses.
 * CSP forbids inline scripts (no 'unsafe-inline' in script-src) and framing (frame-ancestors 'none').
 * HSTS is enabled in production.
 */
export function buildSecurityHeaders(isProd: boolean): SecurityHeaderEntry[] {
  const cspDirectives = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "connect-src 'self' https:",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");

  const headers: SecurityHeaderEntry[] = [
    { key: "Content-Security-Policy", value: cspDirectives },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
  ];

  if (isProd) {
    headers.push({
      key: "Strict-Transport-Security",
      value: "max-age=31536000; includeSubDomains",
    });
  }

  return headers;
}
