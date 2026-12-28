import { appViewport, PRIVATE } from "@/components/app-head";
import { LegalPage } from "@/components/legal/legal-page";
import { SYSTEM_POLICY } from "@/components/legal/system-policy";

/** Each one in a single piece: publishing to production looks for these marks in the build. */
const VERSION = "sistema-2026-12-v1-rascunho";
const EFFECTIVE_DATE = "[data da publicação]";

export const viewport = appViewport;
/** `PRIVATE` goes away when the date comes. */
export const metadata = { ...PRIVATE, title: SYSTEM_POLICY.title };

/** For who uses the app. The one of the landing is /privacidade. */
export default function SystemPolicyPage() {
  return <LegalPage date={EFFECTIVE_DATE} text={SYSTEM_POLICY} version={VERSION} />;
}
