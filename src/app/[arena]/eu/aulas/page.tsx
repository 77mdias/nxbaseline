import { screen } from "@/components/entry/screen";
import { EmptyScreen } from "@/components/shell/shell";
import { enter } from "@/lib/access";

export const metadata = { title: "Aulas · NxBaseline" };

export default screen(async function MyClassesPage({ params }: { params: Promise<{ arena: string }> }) {
  const { roles } = await enter((await params).arena, ["aluno", "responsavel"], "eu/aulas");
  return (
    <EmptyScreen title="Aulas">
      {roles.includes("aluno")
        ? "Você ainda não tem aula marcada. Quando a arena montar a sua turma, ela aparece aqui."
        : "As aulas de quem você acompanha aparecem aqui depois da matrícula."}
    </EmptyScreen>
  );
});
