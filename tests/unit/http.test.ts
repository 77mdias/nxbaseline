import { describe, expect, it } from "vitest";
import { contentSecurityPolicy, createNonce, httpsRedirect, withSecurityHeaders } from "@/server/http";

function directives(csp: string): Map<string, string> {
  return new Map(csp.split("; ").map((part) => [part.split(" ")[0] ?? "", part.split(" ").slice(1).join(" ")]));
}

describe("content security policy", () => {
  it("accepts scripts only from this origin or with the nonce of the request", () => {
    const csp = directives(contentSecurityPolicy(["'nonce-abc'"]));
    expect(csp.get("script-src")).toBe("'self' 'nonce-abc'");
    expect(csp.get("connect-src")).toBe("'self'");
    expect(csp.get("frame-ancestors")).toBe("'none'");
    expect(csp.get("base-uri")).toBe("'none'");
  });

  it("never opens scripts, not even in development", () => {
    for (const dev of [false, true]) {
      expect(directives(contentSecurityPolicy([], dev)).get("script-src")).not.toMatch(/unsafe|https?:|\*/);
    }
    expect(contentSecurityPolicy([])).not.toContain("unsafe");
  });

  it("uses a new nonce every time", () => {
    expect(new Set(Array.from({ length: 50 }, createNonce)).size).toBe(50);
  });
});

describe("security headers", () => {
  it("adds them and keeps status, body and headers of the response", async () => {
    const original = Response.json({ vivo: true }, { status: 201, headers: { "Cache-Control": "no-store" } });
    const secured = withSecurityHeaders(original, "default-src 'self'");
    expect(secured.status).toBe(201);
    expect(secured.headers.get("Cache-Control")).toBe("no-store");
    expect(secured.headers.get("Content-Security-Policy")).toBe("default-src 'self'");
    expect(secured.headers.get("Strict-Transport-Security")).toMatch(/^max-age=\d{8}/);
    expect(secured.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(await secured.json()).toEqual({ vivo: true });
  });

  it("accepts responses without body, such as 304", () => {
    expect(withSecurityHeaders(new Response(null, { status: 304 }), "x").status).toBe(304);
  });
});

describe("https redirect", () => {
  it("sends plain http to https, keeping path and query", () => {
    const redirect = httpsRedirect(new URL("http://nxbaseline.wdias.tech/arena-exemplo?a=1"));
    expect(redirect?.status).toBe(308);
    expect(redirect?.headers.get("Location")).toBe("https://nxbaseline.wdias.tech/arena-exemplo?a=1");
  });

  it.each(["https://nxbaseline.wdias.tech/", "http://localhost:3000/", "http://nexa.localhost:3000/"])(
    "leaves %s alone",
    (url) => expect(httpsRedirect(new URL(url))).toBeNull(),
  );
});
