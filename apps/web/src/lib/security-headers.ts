export interface SecurityHeaderEntry {
  key: string;
  value: string;
}

/**
 * Build Content-Security-Policy header.
 * Never uses 'unsafe-inline' in script-src; uses a per-request nonce when provided.
 */
export function buildContentSecurityPolicy(
  isProd: boolean,
  nonce?: string,
): string {
  const scriptSrcParts = ["'self'"];
  if (nonce) {
    scriptSrcParts.push(`'nonce-${nonce}'`, "'strict-dynamic'");
  }
  if (!isProd) {
    scriptSrcParts.push("'unsafe-eval'");
  }

  return [
    "default-src 'self'",
    `script-src ${scriptSrcParts.join(" ")}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "connect-src 'self' https:",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");
}

/**
 * Build strict HTTP security headers for Next.js responses.
 * CSP forbids inline scripts (no 'unsafe-inline' in script-src) and framing (frame-ancestors 'none').
 * HSTS is enabled in production.
 */
export function buildSecurityHeaders(
  isProd: boolean,
  options?: { includeCsp?: boolean; nonce?: string },
): SecurityHeaderEntry[] {
  const includeCsp = options?.includeCsp ?? true;
  const headers: SecurityHeaderEntry[] = [
    ...(includeCsp
      ? [
          {
            key: "Content-Security-Policy",
            value: buildContentSecurityPolicy(isProd, options?.nonce),
          },
        ]
      : []),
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
