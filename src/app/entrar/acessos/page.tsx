import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ChooseAccess } from "@/components/entry/choose-access";
import { screen } from "@/components/entry/screen";
import { readLinks } from "@/lib/access";
import { LAST_ACCESS, lastFirst, type SearchParams, startPath } from "@/lib/entry";

export const metadata = { title: "Onde você quer entrar? · NxBaseline" };

export default screen(async function ChooseAccessPage({ searchParams }: { searchParams: SearchParams }) {
  const links = await readLinks();
  if (typeof links === "string") redirect("/entrar?aviso=sessao");
  const { arena } = await searchParams;
  const inArena = links.filter((link) => link.arena.slug === arena);
  const options = inArena.length > 1 ? inArena : links;
  if (options.length < 2) redirect(startPath(links));
  return <ChooseAccess links={lastFirst(options, (await cookies()).get(LAST_ACCESS)?.value)} />;
});
