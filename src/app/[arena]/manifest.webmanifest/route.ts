import { NIGHT } from "@/components/app-head";
import { readArena } from "@/lib/access";

const icon = (file: string, size: number, purpose = "any") => ({ src: `/icons/${file}.png`, sizes: `${size}x${size}`, type: "image/png", purpose });

/**
 * One app for each arena, with its name. The bar at the end of the scope keeps out an arena whose name starts with this
 * one. Opening it goes to the first screen of the person, or to the sign-in: it says nothing that `/publico` does not.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ arena: string }> }): Promise<Response> {
  const { slug, nome } = await readArena((await params).arena);
  const home = `/${slug}/`;
  const manifest = {
    id: home,
    start_url: home,
    scope: home,
    name: nome,
    short_name: nome,
    lang: "pt-BR",
    display: "standalone",
    background_color: NIGHT,
    theme_color: NIGHT,
    icons: [icon("icon-192", 192), icon("icon-512", 512), icon("icon-maskable-512", 512, "maskable")],
  };
  return Response.json(manifest, { headers: { "Content-Type": "application/manifest+json" } });
}
