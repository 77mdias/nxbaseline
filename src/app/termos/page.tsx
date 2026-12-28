import { appViewport, PRIVATE } from "@/components/app-head";
import { EntryFrame } from "@/components/entry/entry-frame";

export const viewport = appViewport;
export const metadata = { ...PRIVATE, title: "Termos de Uso · NxBaseline" };

export default function TermsPage() {
  return (
    <EntryFrame title="Termos de Uso">
      <p className="ds-text-lede">Isto é um rascunho. O texto final entra antes do primeiro aluno.</p>
    </EntryFrame>
  );
}
