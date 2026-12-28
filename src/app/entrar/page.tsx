import { redirect } from "next/navigation";
import { EntryFrame } from "@/components/entry/entry-frame";
import { screen } from "@/components/entry/screen";
import { SignIn } from "@/components/entry/sign-in";
import { SignOut } from "@/components/entry/sign-out";
import { refusals } from "@/contracts/acesso";
import { readLinks } from "@/lib/access";
import { readEntryMarks, type SearchParams, startPath } from "@/lib/entry";

export default screen(async function EntryPage({ searchParams }: { searchParams: SearchParams }) {
  const { notice, back } = readEntryMarks(await searchParams);
  const links = notice === "sessao" ? "sem_sessao" : await readLinks();
  if (typeof links === "string") return <SignIn back={back} notice={notice} />;
  if (links.length > 0) redirect(startPath(links));
  return (
    <EntryFrame title="Entre na sua arena.">
      <p className="ds-text-lede">{refusals.sem_vinculo.mensagem}</p>
      <SignOut to="/entrar?aviso=saiu" />
    </EntryFrame>
  );
});
