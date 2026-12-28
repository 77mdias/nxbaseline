import { panelViewport } from "@/components/app-head";
import { TextLink } from "@/components/entry/link";
import { screen } from "@/components/entry/screen";
import { SignOut } from "@/components/entry/sign-out";
import { Shell } from "@/components/shell/shell";
import { ROLES } from "@/contracts/acesso";
import { enter } from "@/lib/access";
import { panelOf, type SearchParams } from "@/lib/entry";
import { menu as memberMenu } from "../eu/menu";
import { menu as managerMenu } from "../gestor/menu";
import { menu as teacherMenu } from "../professor/menu";

export const viewport = panelViewport;
export const metadata = { title: "Minha conta · NxBaseline" };

const MENUS = { gestor: managerMenu, professor: teacherMenu, eu: memberMenu };

type Props = { params: Promise<{ arena: string }>; searchParams: SearchParams };

/** Inside the panel the person came from, as long as it is one of theirs. */
export default screen(async function AccountPage({ params, searchParams }: Props) {
  const entrance = await enter((await params).arena, ROLES, "conta");
  const { de } = await searchParams;
  const panels = entrance.roles.map(panelOf);
  const panel = panels.find((name) => name === de) ?? panels[0] ?? "eu";
  return (
    <Shell entrance={entrance} menu={MENUS[panel]} panel={panel}>
      <h1 className="ds-text-h-section">Minha conta</h1>
      <div className="mt-6 grid gap-5 border-t-2 border-border pt-6">
        {entrance.links.length > 1 && (
          <div>
            <TextLink href="/entrar/acessos">Trocar de acesso</TextLink>
          </div>
        )}
        <SignOut to={`/${entrance.arena.slug}?aviso=saiu`} />
      </div>
    </Shell>
  );
});
