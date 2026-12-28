import { Net } from "../ui/net";
import { ExampleTag } from "../ui/tag";
import { HowItWillWork } from "./notes";
import { Stroke } from "./stroke";

export function Teacher() {
  return (
    <section aria-labelledby="t5" className="band band-sea on-night" id="professores">
      <div className="cols-7-5">
        <div>
          <HowItWillWork />
          <h2 className="ds-text-h-section max-w-[15ch]" id="t5">
            O professor sabe <em>quem vem e quanto recebe.</em>
          </h2>
          <div className="class-card on-light">
            <div className="head">
              <span className="hour">18h</span>
              <p>
                <b>Intermediário, Quadra 2</b>
                <br />
                Sexta, 12 de março
              </p>
              <ExampleTag />
            </div>
            <div className="groups">
              <div>
                <h3>5 vão</h3>
                <p>Marina, Rafael, Bia, Duda e Léo</p>
              </div>
              <div>
                <h3>1 não vai</h3>
                <p>Theo</p>
              </div>
              <div>
                <h3>2 sem resposta</h3>
                <p>Sofia e Igor</p>
              </div>
            </div>
          </div>
          <p className="ds-text-lede lede">
            A resposta vai fechar na hora em que a aula começa. Depois, a chamada do professor vai valer sobre o que o
            aluno disse.
          </p>
          <p className="lede">
            Cada professor vai ver só as próprias turmas e o próprio fechamento. O caixa da arena fica com o gestor.
          </p>
        </div>
        <div>
          <h3 className="ds-text-h-card mb-3">
            Fechamento do Caio, comissão de 40% <ExampleTag />
          </h3>
          <ul className="closing">
            <li>
              <span>
                Rafael Nunes
                <br />
                <small>mensalidade paga</small>
              </span>
              <b>R$ 120,00</b>
            </li>
            <li>
              <span>
                Bia Moraes
                <br />
                <small>mensalidade paga</small>
              </span>
              <b>R$ 100,00</b>
            </li>
            <li>
              <span>
                Duda Reis
                <br />
                <small>mensalidade paga</small>
              </span>
              <b>R$ 100,00</b>
            </li>
            <li className="waiting">
              <span>
                Theo Ramos
                <br />
                <small>aguardando pagamento, fora do total</small>
              </span>
              <b>R$ 120,00</b>
            </li>
          </ul>
          <p className="total">
            Liberado para repasse
            <br />
            <strong>
              R$ 320
              <Stroke
                path="M150 8 C 90 -4, 6 8, 5 42 C 4 76, 90 80, 140 74 C 190 68, 200 44, 188 26 C 176 8, 120 2, 74 9"
                stretch
                viewBox="0 0 200 80"
              />
            </strong>
          </p>
        </div>
      </div>
      <Net className="text-brand-deep" />
    </section>
  );
}
