import { screen } from "@/components/entry/screen";
import { EmptyScreen } from "@/components/shell/shell";
import { enter } from "@/lib/access";

export const metadata = { title: "Turmas · NxBaseline" };

export default screen(async function ClassesPage({ params }: { params: Promise<{ arena: string }> }) {
  await enter((await params).arena, ["professor"], "professor/aulas");
  return (
    <EmptyScreen title="Turmas">Você ainda não tem turma. Quando a arena montar a sua, ela aparece aqui.</EmptyScreen>
  );
});
