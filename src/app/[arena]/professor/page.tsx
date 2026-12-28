import { redirect } from "next/navigation";
import { screen } from "@/components/entry/screen";
import { enter } from "@/lib/access";

export default screen(async function TeacherPage({ params }: { params: Promise<{ arena: string }> }) {
  const { arena } = await enter((await params).arena, ["professor"], "professor/aulas");
  redirect(`/${arena.slug}/professor/aulas`);
});
