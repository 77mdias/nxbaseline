import { Icon } from "../ui/icon";
import { Net } from "../ui/net";
import { ExampleTag } from "../ui/tag";
import { HowItWillWork } from "./notes";

const RULES = [
  { icon: "card", title: "Dá para ler do balcão", text: "O cartão inteiro vai mudar de cor, com a palavra escrita." },
  { icon: "clock", title: "Até o vencimento, continua liberado", text: "Ninguém é barrado no dia 1º porque o mês virou." },
  { icon: "money", title: "Bloqueou? Paga ali mesmo", text: "O botão do Pix vai estar no cartão. Confirmou, liberou." },
  { icon: "check", title: "Um check-in por dia", text: "Você vai acompanhar quem entrou no dia." },
] as const;

export function Members() {
  return (
    <section aria-labelledby="t6" className="band band-sand">
      <div className="cols-7-5">
        <div className="cards">
          <div className="card card-ok">
            <div className="row">
              <b>Carteirinha de sócio</b>
              <ExampleTag />
            </div>
            <p className="state">
              <Icon className="size-[.74em] stroke-3" name="check" />
              liberado
            </p>
            <div className="row">
              <span>
                <small>Sócia</small>
                <b>Helena Dutra</b>
              </span>
              <span>
                <small>Vale até</small>
                <b>5 de abril</b>
              </span>
            </div>
          </div>
          <div className="card card-blocked">
            <p className="state">
              <Icon className="size-[.74em] stroke-3" name="close" />
              bloqueado
            </p>
            <div className="row">
              <span>
                <small>Sócio</small>
                <b>Otávio Lins</b>
              </span>
              <span>
                <small>Venceu em</small>
                <b>5 de março</b>
              </span>
            </div>
          </div>
        </div>
        <div>
          <HowItWillWork />
          <h2 className="ds-text-h-section" id="t6">
            Sócio em dia entra. <em>Atrasado, regulariza.</em>
          </h2>
          <ul className="rules">
            {RULES.map(({ icon, title, text }) => (
              <li key={title}>
                <Icon name={icon} />
                <span>
                  <b>{title}</b>
                  {text}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <Net className="text-bg" />
    </section>
  );
}
