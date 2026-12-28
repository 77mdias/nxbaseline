import { Net } from "../ui/net";
import { HowItWillWork } from "./notes";
import { Stroke } from "./stroke";

const SWAPS = [
  ["Conferir Pix por Pix no extrato", "A mensalidade paga entra no caixa sozinha"],
  ["Descobrir o atraso no fechamento", "O nome aparece no dia seguinte ao vencimento"],
  ["Perguntar no grupo quem vem hoje", "O aluno responde “Vou” ou “Não vou”"],
  ["Refazer a conta da comissão", "Gestor e professor veem o mesmo fechamento"],
  ["Procurar o sócio no caderno", "A carteirinha mostra se está liberado"],
  ["Desenhar a chave do torneio à mão", "A tabela sai pronta, sem dupla em dois jogos ao mesmo tempo"],
];

export function Routine() {
  return (
    <section aria-labelledby="t2" className="band band-sand">
      <HowItWillWork />
      <h2 className="ds-text-h-section" id="t2">
        <span className="crossed">
          “Manda o comprovante no grupo.”
          <Stroke path="M0 11 C 22 8.5, 48 12.5, 100 9" stretch viewBox="0 0 100 20" />
        </span>
        <br />
        <em>Não precisa.</em>
      </h2>
      <p className="ds-text-lede lede max-w-[60ch]">
        Planilha, grupo e caderno funcionam até o fim do mês chegar. Aqui está o que vai sair da rotina. As telas desta
        página são exemplos.
      </p>
      <p className="swap-head">
        <span>Hoje</span>
        <b>Quando a sua arena entrar</b>
      </p>
      <ul className="swap">
        {SWAPS.map(([before, after]) => (
          <li key={before}>
            <s>{before}</s>
            <b>{after}</b>
          </li>
        ))}
      </ul>
      <Net className="text-bg" />
    </section>
  );
}
