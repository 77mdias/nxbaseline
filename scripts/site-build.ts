/**
 * Turns pages of a ready build (`pnpm build`) into the files of the landing, in `dist/site`:
 *   node scripts/site-build.ts [page...]    without arguments, every page the landing must have
 */
import { createHash } from "node:crypto";
import { cpSync, globSync, rmSync, writeFileSync } from "node:fs";
import { preview } from "vite";
import { contentSecurityPolicy, FONT_CACHE, securityHeaders } from "../src/server/http.ts";

const OUT = "dist/site";
const pages = process.argv.length > 2 ? process.argv.slice(2) : ["/", "/privacidade"];

// No page here reaches a database; the address only has to exist for the Worker to start.
process.env.CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_DB_APP ??= "postgres://nobody:nothing@127.0.0.1:1/none";
process.env.CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_DB_AUTH ??= "postgres://nobody:nothing@127.0.0.1:1/none";
const server = await preview({ logLevel: "warn", preview: { host: "127.0.0.1", port: 0 } });
const origin = server.resolvedUrls?.local[0];

async function capture(path: string, status: number): Promise<string> {
  const response = await fetch(new URL(path, origin));
  if (response.status !== status) {
    throw new Error(`a página ${path} respondeu ${response.status}, e não ${status}. Confira se ela existe em src/app.`);
  }
  // The nonce was only good for that answer: the policy of a file names each script by its hash.
  const html = (await response.text()).replaceAll(/ nonce="[^"]*"/g, "");
  if (/https?:\/\/(?:localhost|127\.0\.0\.1)/.test(html)) {
    throw new Error(`a página ${path} leva o endereço desta máquina. Defina metadataBase com o endereço do site.`);
  }
  return html;
}

try {
  rmSync(OUT, { recursive: true, force: true });
  // Leaves out what only the build tools read.
  cpSync("dist/client", OUT, { recursive: true, filter: (path) => !/\/(?:\.|_headers$|vinext-)/.test(path) });

  const hashes = new Set<string>();
  for (const page of pages) {
    const html = await capture(page, 200);
    for (const [, script = ""] of html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)) {
      hashes.add(`'sha256-${createHash("sha256").update(script).digest("base64")}'`);
    }
    writeFileSync(`${OUT}/${page === "/" ? "index" : page.slice(1)}.html`, html);
  }

  // Three parts, because one alone would be the address of an arena, looked up in the database.
  // One file for any missing address: hydration would compare it with the address where it was saved.
  const notFound = (await capture("/pagina/que/nao-existe", 404))
    .replaceAll(/<script[\s\S]*?<\/script>/g, "")
    .replaceAll(/<link rel="modulepreload"[^>]*>/g, "");
  writeFileSync(`${OUT}/404.html`, notFound);

  // A form opened over plain http still sends the contact encrypted. One rule for every path, because a
  // second one that matched the same address would add to this policy instead of replacing it.
  const csp = `${contentSecurityPolicy([...hashes])}; upgrade-insecure-requests`;
  const headers = [
    "/*",
    ...Object.entries(securityHeaders(csp)).map(([name, value]) => `  ${name}: ${value}`),
    // File by file: a pattern would also keep the 404 of a missing file, such as one from another version.
    ...globSync("_next/static/**/*.*", { cwd: OUT }).flatMap((file) => [
      `/${file}`,
      "  Cache-Control: public, max-age=31536000, immutable",
    ]),
    ...globSync("fonts/*.woff2", { cwd: OUT }).flatMap((file) => [`/${file}`, `  Cache-Control: ${FONT_CACHE}`]),
  ];
  // Over these limits Cloudflare ignores the line, or the rules after the first 100, without failing.
  if (headers.some((line) => line.length > 2000)) {
    throw new Error(`${hashes.size} scripts embutidos não cabem na política: a Cloudflare aceita 2000 caracteres por linha.`);
  }
  const rules = headers.filter((line) => line.startsWith("/")).length;
  if (rules > 100) throw new Error(`o _headers tem ${rules} regras, e a Cloudflare aceita 100.`);
  writeFileSync(`${OUT}/_headers`, `${headers.join("\n")}\n`);
  console.log(`${OUT}: ${pages.join(", ")} e a página 404, com ${hashes.size} scripts embutidos na política.`);
} finally {
  await server.close();
}
