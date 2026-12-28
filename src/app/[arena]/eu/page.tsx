import { redirect } from "next/navigation";
import { screen } from "@/components/entry/screen";
import { enter } from "@/lib/access";

export default screen(async function MemberPage({ params }: { params: Promise<{ arena: string }> }) {
  const { arena, roles } = await enter((await params).arena, ["aluno", "socio", "responsavel"], "eu");
  redirect(`/${arena.slug}/eu/${roles.some((role) => role !== "socio") ? "aulas" : "carteirinha"}`);
});
