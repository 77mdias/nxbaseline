import { type ComponentProps } from "react";
import { Net } from "../ui/net";
import { ExampleTag, StatusTag } from "../ui/tag";
import { HowItWillWork } from "./notes";
import { Stroke } from "./stroke";

type Bill = [name: string, plan: string, amount: string, status: ComponentProps<typeof StatusTag>["status"], text: string];

const BILLS: Bill[] = [
  ["Theo Ramos", "4x por semana", "R$ 300,00", "late", "Atrasado 7 dias"],
  ["Sofia Prado", "3x por semana", "R$ 250,00", "late", "Atrasado 7 dias"],
  ["Igor Bastos", "3x por semana", "R$ 250,00", "late", "Atrasado 2 dias"],
  ["Lia Fontes", "2x por semana", "R$ 200,00", "late", "Atrasado 2 dias"],
  ["Marina Costa", "3x por semana", "R$ 250,00", "due", "Vence dia 15"],
  ["Rafael Nunes", "4x por semana", "R$ 300,00", "paid", "Pago dia 4"],
  ["Bia Moraes", "3x por semana", "R$ 250,00", "paid", "Pago dia 5"],
];

export function Billing() {
  return (
    <section aria-labelledby="t4" className="band band-warm">
      <div className="cols-5-7">
        <div className="with-arrow">
          <HowItWillWork />
          <h2 className="ds-text-h-section" id="t4">
            Atraso aparece <em>no dia seguinte, não no fim do mês.</em>
          </h2>
          <p className="ds-text-lede lede">
            Quem venceu e não pagou vai subir para o topo da lista. Você vai copiar o Pix e mandar, ou dar baixa no que
            recebeu em dinheiro.
          </p>
          <p className="lede">
            Na baixa em dinheiro, vai ficar registrado quem recebeu, e o Pix daquele mês deixa de valer. Isso evita
            pagamento em dobro.
          </p>
          <Stroke path="M4 62 C 40 66, 78 52, 118 14 M96 12 L120 10 L116 34" viewBox="0 0 130 70" />
        </div>
        <div className="bills">
          <table>
            <caption>
              Cobranças de março <span className="ml-2"><ExampleTag /></span>
            </caption>
            <thead>
              <tr>
                <th scope="col">Aluno</th>
                <th scope="col">Plano</th>
                <th scope="col">Valor</th>
                <th scope="col">Situação</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {BILLS.map(([name, plan, amount, status, text], index) => (
                <tr className={index === 0 ? "target" : undefined} key={name}>
                  <td>{name}</td>
                  <td>{plan}</td>
                  <td>{amount}</td>
                  <td>
                    <StatusTag status={status}>{text}</StatusTag>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <Net className="text-bg-warm" />
    </section>
  );
}
