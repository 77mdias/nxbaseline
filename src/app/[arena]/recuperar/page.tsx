import { RecoverPage } from "@/components/entry/recover-page";
import { screen } from "@/components/entry/screen";
import { readArena } from "@/lib/access";

export const metadata = { title: "Recuperar senha · NxBaseline" };

export default screen(async function RecoverPasswordPage({ params }: { params: Promise<{ arena: string }> }) {
  const { slug } = await readArena((await params).arena);
  return <RecoverPage arena={slug} />;
});
