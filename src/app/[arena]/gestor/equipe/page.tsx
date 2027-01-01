import { screen } from "@/components/entry/screen";
import { NotLoaded } from "@/components/shell/not-loaded";
import { Team } from "@/components/team/team";
import { enter, readTeam } from "@/lib/access";

export const metadata = { title: "Gestores · NxBaseline" };

export default screen(async function TeamPage({ params }: { params: Promise<{ arena: string }> }) {
  const { arena } = await enter((await params).arena, ["gestor"], "gestor/equipe");
  const team = (await readTeam(arena.slug))?.answer;
  return team ? <Team arena={arena} team={team} /> : <NotLoaded />;
});
