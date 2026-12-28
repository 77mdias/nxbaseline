import { redirect } from "next/navigation";
import { screen } from "@/components/entry/screen";
import { NexaSignIn } from "@/components/nexa/sign-in";
import { nexaTitle, readNexa } from "@/lib/access";
import { readEntryMarks, type SearchParams } from "@/lib/entry";

export const generateMetadata = nexaTitle("Entrar");

export default screen(async function NexaEntryPage({ searchParams }: { searchParams: SearchParams }) {
  // Also what makes this page a 404 at the address of the app.
  const arenas = await readNexa();
  const { notice, back } = readEntryMarks(await searchParams);
  if (arenas && notice !== "sessao") redirect("/nexa/arenas");
  return <NexaSignIn back={back} notice={notice} />;
}, "/nexa/entrar");
