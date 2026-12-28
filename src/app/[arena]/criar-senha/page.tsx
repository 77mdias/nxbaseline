import { redirect } from "next/navigation";
import { CreatePassword } from "@/components/entry/create-password";
import { screen } from "@/components/entry/screen";
import { readArena, readLinks } from "@/lib/access";

export const metadata = { title: "Criar a senha · NxBaseline" };

/** Only for whoever came in with a temporary password. */
export default screen(async function CreatePasswordPage({ params }: { params: Promise<{ arena: string }> }) {
  const { slug } = await readArena((await params).arena);
  if ((await readLinks()) !== "trocar_senha") redirect(`/${slug}`);
  return <CreatePassword arena={slug} />;
});
