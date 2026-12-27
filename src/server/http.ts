const LOCAL_HOST = /^(localhost|127\.0\.0\.1|.+\.localhost)$/;

/** Custom Domains also answer plain http, so the Worker itself sends people to https. */
export function httpsRedirect(url: URL): Response | null {
  if (url.protocol !== "http:" || LOCAL_HOST.test(url.hostname)) return null;
  const target = new URL(url);
  target.protocol = "https:";
  return Response.redirect(target.href, 308);
}

export function createNonce(): string {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
}

/**
 * No third-party source and no `unsafe-inline`/`unsafe-eval` for scripts. vinext writes inline
 * scripts to hydrate, and each one carries the nonce it reads from this policy.
 * `dev` only opens what Vite needs for hot reload: styles injected by script and its websocket.
 */
export function contentSecurityPolicy(nonce: string, dev = false): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}'`,
    `style-src 'self'${dev ? " 'unsafe-inline'" : ""}`,
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src 'self'${dev ? " ws:" : ""}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

export function withSecurityHeaders(response: Response, csp: string): Response {
  const secured = new Response(response.body, response);
  secured.headers.set("Content-Security-Policy", csp);
  secured.headers.set("Strict-Transport-Security", "max-age=31536000");
  secured.headers.set("X-Content-Type-Options", "nosniff");
  // Invite and authorization links carry a token in the path: no other site gets the address.
  secured.headers.set("Referrer-Policy", "same-origin");
  secured.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  return secured;
}
