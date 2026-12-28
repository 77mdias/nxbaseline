import { redirect } from "next/navigation";
import { screen } from "@/components/entry/screen";
import { SignIn } from "@/components/entry/sign-in";
import { readArena, readLinks } from "@/lib/access";
import { readEntryMarks, type SearchParams, startPath } from "@/lib/entry";

export const metadata = { title: "Entrar · NxBaseline" };

type Props = { params: Promise<{ arena: string }>; searchParams: SearchParams };

export default screen(async function ArenaEntryPage({ params, searchParams }: Props) {
  const arena = await readArena((await params).arena);
  const { notice, back } = readEntryMarks(await searchParams);
  // A manager screen that asked for a new sign-in: looking at the accesses here would send the person back to it.
  if (notice !== "sessao") {
    const links = await readLinks();
    if (links === "trocar_senha") redirect(`/${arena.slug}/criar-senha`);
    // Whoever has access only to other arenas may still have another account here.
    if (links !== "sem_sessao" && links.some((link) => link.arena.slug === arena.slug)) redirect(startPath(links, arena.slug));
  }
  return <SignIn arena={arena} back={back} notice={notice} />;
});
