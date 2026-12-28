import { appViewport, PRIVATE } from "@/components/app-head";
import { LegalPage } from "@/components/legal/legal-page";
import { TERMS } from "@/components/legal/terms";
import { TERMS_VERSION } from "@/lib/terms";

/** In a single piece: publishing to production looks for this mark in the build. */
const EFFECTIVE_DATE = "[data da publicação]";

export const viewport = appViewport;
/** `PRIVATE` goes away when the date comes. */
export const metadata = { ...PRIVATE, title: "Termos de Uso · NxBaseline" };

export default function TermsPage() {
  return <LegalPage date={EFFECTIVE_DATE} text={TERMS} version={TERMS_VERSION} />;
}
