import { HOME_PAGE, PRIVACY_PAGE } from "@/components/sales/links";
import { POLICY } from "@/components/sales/policy";
import { shareable } from "@/components/sales/share";
import { SideBar } from "@/components/sales/side-bar";

/** Filled in on the day the page is published. Until then the publish command refuses this exact text. */
const EFFECTIVE_DATE = "[data da publicação]";

export const metadata = shareable(
  PRIVACY_PAGE,
  "Política de Privacidade do NxBaseline",
  "Esta página explica o que acontece com os dados que você envia no formulário do NxBaseline.",
);

export default function PrivacyPage() {
  return (
    <div className="sales">
      <SideBar home={HOME_PAGE}>
        <a className="back" href={HOME_PAGE}>
          Voltar para a página
        </a>
      </SideBar>
      <main className="policy">
        <div className="title">
          <h1 className="ds-text-display">Política de Privacidade</h1>
          <p className="mt-5">{`Versão landing-2026-12-v2, vigente desde ${EFFECTIVE_DATE}.`}</p>
          <p className="ds-text-lede">
            Esta página explica o que acontece com os dados que você envia no formulário do NxBaseline. O sistema ainda está
            em construção e terá a própria política quando abrir.
          </p>
        </div>
        <nav aria-label="Seções da política" className="on-accent">
          {POLICY.map(({ id, title }) => (
            <a href={`#${id}`} key={id}>
              {title}
            </a>
          ))}
        </nav>
        <div>
          {POLICY.map(({ id, title, body }) => (
            <section aria-labelledby={`t-${id}`} id={id} key={id}>
              <h2 id={`t-${id}`}>{title}</h2>
              {body}
            </section>
          ))}
        </div>
      </main>
    </div>
  );
}
