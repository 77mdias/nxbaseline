import { RegisterArena } from "@/components/nexa/register-arena";
import { enterNexa, nexaTitle } from "@/lib/access";
import { appHost } from "@/lib/api";
import { panel } from "../../panel";

export const generateMetadata = nexaTitle("Cadastrar arena");

export default panel(async function RegisterArenaPage() {
  const arenas = await enterNexa("arenas/nova");
  const organizations = new Map(arenas.map(({ organizacao }) => [organizacao.id, organizacao]));
  return <RegisterArena host={appHost()} organizations={[...organizations.values()]} />;
});
