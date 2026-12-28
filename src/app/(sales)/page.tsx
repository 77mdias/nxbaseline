import { Billing } from "@/components/sales/billing";
import { Contact } from "@/components/sales/contact";
import { DrawStrokes } from "@/components/sales/draw-strokes";
import { Footer } from "@/components/sales/footer";
import { Hero } from "@/components/sales/hero";
import { HOME_PAGE } from "@/components/sales/links";
import { Members } from "@/components/sales/members";
import { Pix } from "@/components/sales/pix";
import { Plans } from "@/components/sales/plans";
import { Questions } from "@/components/sales/questions";
import { Routine } from "@/components/sales/routine";
import { SectionNav } from "@/components/sales/section-nav";
import { shareable } from "@/components/sales/share";
import { SideBar } from "@/components/sales/side-bar";
import { Steps } from "@/components/sales/steps";
import { Teacher } from "@/components/sales/teacher";
import { Tournament } from "@/components/sales/tournament";
import { ButtonLink } from "@/components/ui/button";

export const metadata = shareable(
  HOME_PAGE,
  "NxBaseline: gestão de arenas de areia e padel, em construção",
  "Turmas, Pix, comissão, sócios e torneios da sua arena numa tela. O sistema está em construção: deixe um contato.",
);

export default function HomePage() {
  return (
    <div className="sales">
      <SideBar home="#top">
        <SectionNav />
        <ButtonLink href="#contato" variant="ink">
          Quero conhecer
        </ButtonLink>
        <p className="price">
          <b>
            Vai custar
            <br />
            R$ 299 por mês
          </b>
          <strong>Em construção.</strong> 30 dias de teste quando a sua arena entrar.
        </p>
      </SideBar>
      <div>
        <main>
          <Hero />
          <Routine />
          <Pix />
          <Billing />
          <Teacher />
          <Members />
          <Tournament />
          <Steps />
          <Plans />
          <Questions />
          <Contact />
        </main>
        <Footer />
      </div>
      <DrawStrokes />
    </div>
  );
}
