import { redirect } from "next/navigation";
import { Controller } from "@/components/account/controller";
import { SignInWays } from "@/components/account/sign-in-ways";
import { panelViewport } from "@/components/app-head";
import { TextLink } from "@/components/entry/link";
import { screen } from "@/components/entry/screen";
import { SignOut } from "@/components/entry/sign-out";
import { NotLoaded } from "@/components/shell/not-loaded";
import { Shell } from "@/components/shell/shell";
import { ROLES } from "@/contracts/acesso";
import { ApiFailed, enter, readController, readMe } from "@/lib/access";
import { panelOf, type SearchParams, signInAgainPath } from "@/lib/entry";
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
  const { arena, links, roles } = entrance;
  const { de } = await searchParams;
  const panels = roles.map(panelOf);
  const panel = panels.find((name) => name === de) ?? panels[0] ?? "eu";
  const [me, controller] = await Promise.all([
    readMe().catch((error: unknown) => {
      if (error instanceof ApiFailed) return undefined;
      throw error;
    }),
    readController(arena.slug),
  ]);
  // The session has just ended.
  if (me === null) redirect(signInAgainPath(arena.slug, `/${arena.slug}/conta`));
  return (
    <Shell entrance={entrance} menu={MENUS[panel]} panel={panel}>
      <div className="grid max-w-[720px] gap-9">
        {me ? (
          <>
            <h1 className="ds-text-h-section">Minha conta</h1>
            <SignInWays me={me} profile={links.some(({ papel }) => papel === "gestor") ? "gestor" : "pessoa"} />
          </>
        ) : (
          <NotLoaded />
        )}
        <div className="grid gap-5 border-t-2 border-border pt-6">
          {links.length > 1 && (
            <div>
              <TextLink href="/entrar/acessos">Trocar de acesso</TextLink>
            </div>
          )}
          <SignOut to={`/${arena.slug}?aviso=saiu`} />
        </div>
        <Controller arena={arena} read={{ data: controller?.answer, failed: controller?.answer ? undefined : controller ? "sem_sessao" : "falha" }} />
      </div>
    </Shell>
  );
});
