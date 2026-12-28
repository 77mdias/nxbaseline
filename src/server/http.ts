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
 * scripts to hydrate: `inlineScripts` names the ones that may run, by the nonce of the request
 * (`'nonce-…'`) or, in a page saved as a file, by the hash of each one (`'sha256-…'`).
 * `dev` only opens what Vite needs for hot reload: styles injected by script and its websocket.
 */
export function contentSecurityPolicy(inlineScripts: string[], dev = false): string {
  return [
    "default-src 'self'",
    ["script-src 'self'", ...inlineScripts].join(" "),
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

/** Fonts have no hash in the name: new content needs a new name, or people keep the old one for 30 days. */
export const FONT_CACHE = "public, max-age=2592000";

export function securityHeaders(csp: string): Record<string, string> {
  return {
    "Content-Security-Policy": csp,
    "Strict-Transport-Security": "max-age=31536000",
    "X-Content-Type-Options": "nosniff",
    // Invite and authorization links carry a token in the path: no other site gets the address.
    "Referrer-Policy": "same-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  };
}

/** Staging stays out of search engines: pages, files, redirects and errors. */
export function hideStaging(response: Response, ambiente?: string): Response {
  if (ambiente !== "homologacao") return response;
  const hidden = new Response(response.body, response);
  hidden.headers.set("X-Robots-Tag", "noindex, nofollow");
  return hidden;
}

export function withSecurityHeaders(response: Response, csp: string): Response {
  const secured = new Response(response.body, response);
  for (const [name, value] of Object.entries(securityHeaders(csp))) secured.headers.set(name, value);
  return secured;
}
