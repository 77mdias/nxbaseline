import { ArenaList } from "@/components/nexa/arena-list";
import { ButtonLink } from "@/components/ui/button";
import { enterNexa, nexaTitle } from "@/lib/access";
import { lacksPrivacyData } from "@/lib/nexa";
import { panel } from "../panel";

export const generateMetadata = nexaTitle("Arenas");

export default panel(async function ArenasPage() {
  const arenas = await enterNexa("arenas");
  return (
    <div className="grid gap-8">
      <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-5">
        <h1 className="ds-text-h-section">Arenas</h1>
        <ButtonLink href="/nexa/arenas/nova">Cadastrar arena</ButtonLink>
      </div>
      {arenas.length > 0 ? (
        <ArenaList arenas={arenas} />
      ) : (
        <p className="border-t-2 border-border pt-6 text-text-soft">Nenhuma arena ainda.</p>
      )}
      {arenas.some(lacksPrivacyData) && (
        <p className="max-w-[60ch] text-base text-text-soft">
          Dados para a autorização: CNPJ, endereço e contato de privacidade. Sem eles, nenhuma autorização de menor sai.
        </p>
      )}
    </div>
  );
});
