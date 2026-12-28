import { appViewport, PRIVATE } from "@/components/app-head";
import { LegalPage } from "@/components/legal/legal-page";
import { TERMS } from "@/components/legal/terms";

/** Each one in a single piece: publishing to production looks for these marks in the build. */
const VERSION = "termos-2026-12-v2-rascunho";
const EFFECTIVE_DATE = "[data da publicação]";

export const viewport = appViewport;
/** `PRIVATE` goes away when the date comes. */
export const metadata = { ...PRIVATE, title: "Termos de Uso · NxBaseline" };

export default function TermsPage() {
  return <LegalPage date={EFFECTIVE_DATE} text={TERMS} version={VERSION} />;
}
