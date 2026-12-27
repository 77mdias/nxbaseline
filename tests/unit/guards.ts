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
  const server = /["'`](?:@\/|(?:\.{1,2}\/)+(?:[^"'`]*\/)?)(?:server|worker)(?:[/.][^"'`]*)?["'`]/g;
  const platform = /["'`](?:cloudflare:|use cache)[^"'`]*["'`]/g;
  return [...(source.match(server) ?? []), ...(source.match(platform) ?? [])];
}

const DESTRUCTIVE = [
  /\bdrop\b/i,
  /\brename\b/i,
  /\b(?:delete\s+from|then\s+delete)\b/i,
  /\btruncate\s+(?!on\b)\S/i,
  /\balter\s+(?:column\s+)?\S+\s+(?:set\s+data\s+)?type\b/i,
];

/** Comments, strings and `$$ … $$` blocks, whichever comes first: a `--` inside a string is not a comment. */
const TOKENS = /--.*$|\/\*[\s\S]*?\*\/|'(?:[^']|'')*'|(\$\w*\$)([\s\S]*?)\1/gm;

/** What a migration runs: no comments, and no body of a function it only creates. */
function executedSql(sql: string): string {
  let executed = "";
  let end = 0;
  for (const token of sql.matchAll(TOKENS)) {
    executed += sql.slice(end, token.index);
    end = token.index + token[0].length;
    const block = token[2];
    const createsFunction = /\bcreate\s+(?:or\s+replace\s+)?(?:function|procedure)\b[^;]*$/i.test(executed);
    if (token[0].startsWith("'")) executed += token[0];
    else executed += block === undefined || createsFunction ? " " : ` ${executedSql(block)} `;
  }
  return executed + sql.slice(end);
}

/**
 * True when a dbmate migration erases, renames or retypes something without the line
 * `-- destrutiva: aprovada`. A file may have several `up` blocks, and dbmate runs them all.
 * shortcut: it reads the text, so calling a function that erases is not seen; that is for the review.
 */
export function unapprovedDestruction(migration: string): boolean {
  const up = migration
    .split(/^(?=--\s*migrate:(?:up|down)\b)/m)
    .filter((block) => !/^--\s*migrate:down/.test(block))
    .join("");
  if (/^--\s*destrutiva:\s*aprovada\s*$/m.test(up)) return false;
  const executed = executedSql(up);
  return DESTRUCTIVE.some((pattern) => pattern.test(executed));
}
