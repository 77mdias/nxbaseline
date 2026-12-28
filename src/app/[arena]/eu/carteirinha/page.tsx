import { screen } from "@/components/entry/screen";
import { EmptyScreen } from "@/components/shell/shell";
import { enter } from "@/lib/access";

export const metadata = { title: "Carteirinha · NxBaseline" };

export default screen(async function MemberCardPage({ params }: { params: Promise<{ arena: string }> }) {
  await enter((await params).arena, ["socio"], "eu/carteirinha");
  return <EmptyScreen title="Carteirinha">Sua carteirinha aparece aqui quando a arena confirmar o seu plano.</EmptyScreen>;
});
