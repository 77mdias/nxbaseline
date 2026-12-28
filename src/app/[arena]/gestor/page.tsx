import { screen } from "@/components/entry/screen";
import { EmptyScreen } from "@/components/shell/shell";
import { enter } from "@/lib/access";

export const metadata = { title: "Hoje · NxBaseline" };

export default screen(async function TodayPage({ params }: { params: Promise<{ arena: string }> }) {
  await enter((await params).arena, ["gestor"], "gestor");
  return <EmptyScreen title="Hoje">Nada para hoje. As aulas e os pagamentos do dia aparecem aqui.</EmptyScreen>;
});
