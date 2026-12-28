import { ArenaRecord } from "@/components/nexa/arena-record";
import { ButtonLink } from "@/components/ui/button";
import { enterNexa, nexaTitle } from "@/lib/access";
import { appHost } from "@/lib/api";
import { panel } from "../../panel";

export const generateMetadata = nexaTitle("Arena");

type Props = { params: Promise<{ id: string }> };

export default panel(async function ArenaPage({ params }: Props) {
  const arenas = await enterNexa(`arenas/${(await params).id}`);
  const { id } = await params;
  const arena = arenas.find((one) => one.id === id);
  if (arena) return <ArenaRecord arena={arena} host={appHost()} />;
  return (
    <div className="grid justify-items-start gap-6">
      <h1 className="ds-text-h-section">Não achamos esta arena.</h1>
      <ButtonLink href="/nexa/arenas">Ver as arenas</ButtonLink>
    </div>
  );
});
