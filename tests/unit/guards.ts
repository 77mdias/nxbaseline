import { readdirSync } from "node:fs";
import { parse } from "node:path";
import type { RouteInfo } from "@/server/api/access";

/** Routes whose first handler is not `requireRole(…)`. */
export function routesWithoutRole(routes: RouteInfo[]): string[] {
  return routes.filter(({ roles }) => !roles).map(({ method, path }) => `${method} ${path}`);
}

/** Files at the root of `src/app` that Next serves under another name. */
const METADATA_FILES: Record<string, string> = {
  manifest: "manifest.webmanifest",
  robots: "robots.txt",
  sitemap: "sitemap.xml",
  favicon: "favicon.ico",
  icon: "icon",
  "apple-icon": "apple-icon",
  "opengraph-image": "opengraph-image",
  "twitter-image": "twitter-image",
};

/** First path segment of every page: `(groups)` do not show in the address, `[params]` are not fixed names. */
export function pageSegments(appDir: string): string[] {
  return readdirSync(appDir, { withFileTypes: true }).flatMap((entry) => {
    if (!entry.isDirectory()) return METADATA_FILES[parse(entry.name).name] ?? [];
    if (entry.name.startsWith("(")) return pageSegments(`${appDir}/${entry.name}`);
    return /^[[_@]/.test(entry.name) ? [] : entry.name;
  });
}

/** First fixed segment of every API route: after `/api/v1` comes either one of these or an arena slug. */
export function apiSegments(routes: RouteInfo[]): string[] {
  return routes
    .map(({ path }) => /^\/api\/v1\/([^/]+)/.exec(path)?.[1])
    .filter((segment): segment is string => segment !== undefined && !/^[:*]/.test(segment));
}

/** What screens must not touch: server code, Cloudflare resources and the framework cache. */
export function forbiddenInScreens(source: string): string[] {
  return source.match(/["'`](?:@\/server|(?:\.{1,2}\/)+(?:[^"'`]*\/)?server|cloudflare:|use cache)[^"'`]*["'`]/g) ?? [];
}

const DESTRUCTIVE = [
  /\bdrop\b/i,
  /\brename\b/i,
  /\bdelete\s+from\b/i,
  /\btruncate\s+(?!on\b)\S/i,
  /\balter\s+(?:column\s+)?\S+\s+(?:set\s+data\s+)?type\b/i,
];

/**
 * True when the `up` part of a dbmate migration erases, renames or retypes something without the line
 * `-- destrutiva: aprovada`. The body of a function does not run in the migration, so it does not count.
 */
export function unapprovedDestruction(migration: string): boolean {
  const up = migration.split(/^--\s*migrate:down/m)[0] ?? "";
  if (/^--\s*destrutiva:\s*aprovada\s*$/m.test(up)) return false;
  const statements = up
    .replace(/--.*$/gm, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(create\s+(?:or\s+replace\s+)?(?:function|procedure)\b[^;]*?)(\$\w*\$)[\s\S]*?\2/gi, "$1");
  return DESTRUCTIVE.some((pattern) => pattern.test(statements));
}
