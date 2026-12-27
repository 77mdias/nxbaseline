/**
 * Names an arena can never use as its slug, because the first path segment is already taken.
 * The arena sign-up checks this list, and `tests/unit/guards.test.ts` fails when a page, a public
 * file or an API route claims a first segment that is missing here.
 */
export const RESERVED_NAMES: ReadonlySet<string> = new Set([
  // Pages
  "entrar",
  "nexa",
  "app",
  "torneio",
  "privacidade",
  "termos",
  // API: /api, and the first segment after /api/v1, where an arena slug also goes
  "api",
  "sair",
  "senha",
  "2fa",
  "eu",
  "eventos",
  "publico",
  "webhooks",
  // Files in public/
  "_headers",
  "favicon.svg",
  "fonts",
  "icons",
  "landing",
  "logo.svg",
  "logo.webp",
  "logo-dark.svg",
  "logo-horizontal.svg",
  "logo-horizontal-dark.svg",
  "logo-horizontal-mono.svg",
  // Files browsers and crawlers ask for
  "favicon.ico",
  "manifest.webmanifest",
  "robots.txt",
  "sitemap.xml",
  ".well-known",
  // Framework and platform
  "_next",
  "_vinext",
  "cdn-cgi",
]);
