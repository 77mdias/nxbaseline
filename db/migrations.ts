import { readdirSync, readFileSync } from "node:fs";

/** What dbmate calls a migration, and the version it takes from the name. */
const MIGRATION = /^(\d+).*\.sql$/;

const migrationsIn = (dir: string) => readdirSync(dir).filter((file) => MIGRATION.test(file)).toSorted();

/** The version of every migration: the build keeps them, and `/api/saude` looks for them in the database. */
export const migrationVersions = (dir = "db/migrations") => migrationsIn(dir).map((file) => file.replace(MIGRATION, "$1"));

/** Files that erase, rename or retype something without the line that approves it. */
export const unapprovedMigrations = (dir = "db/migrations") =>
  migrationsIn(dir).filter((file) => unapprovedDestruction(readFileSync(`${dir}/${file}`, "utf8")));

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
