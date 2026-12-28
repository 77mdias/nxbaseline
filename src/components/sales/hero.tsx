import { ButtonLink } from "../ui/button";
import { Net } from "../ui/net";
import { ExampleTag } from "../ui/tag";
import { AiImageNote, Terms, UnderConstruction } from "./notes";
import { Score } from "./score";

export function Hero() {
  return (
    <section aria-labelledby="t1" className="hero band-night on-night">
      <div className="scene">
        <picture>
          <source height={1110} media="(max-width: 640px)" srcSet="/landing/quadra-de-cima-mobile.webp" width={900} />
          {/* The framework image writes a `style` attribute, which the Content-Security-Policy blocks. */}
          {/* oxlint-disable-next-line nextjs/no-img-element */}
          <img alt="" fetchPriority="high" height={1125} src="/landing/quadra-de-cima.webp" width={2000} />
        </picture>
        <div className="talk">
          <h1 className="ds-text-display" id="t1">
            O mês inteiro
            <br />
            <em>numa tela.</em>
          </h1>
          <p className="ds-text-lede lede">
            Turmas, mensalidades, comissão de professor, sócios e torneios da sua arena. O aluno vai pagar no Pix, e a
            baixa vai entrar sozinha.
          </p>
          <UnderConstruction />
          <ButtonLink className="mt-7" href="#contato">
            Quero conhecer
          </ButtonLink>
          <Terms />
        </div>
        <AiImageNote />
      </div>
      <dl className="board">
        <div>
          <dt>
            Recebido em março <ExampleTag>Exemplo do projeto, com nomes e valores inventados</ExampleTag>
          </dt>
          <dd className="score ds-text-score tabular-nums">
            <small>R$</small>
            <Score value="24.750" />
          </dd>
        </div>
        <div>
          <dt>A receber</dt>
          <dd className="amount">R$ 4.500</dd>
          <dd className="note">18 mensalidades a vencer</dd>
        </div>
        <div>
          <dt>Atrasado</dt>
          <dd className="amount">R$ 1.000</dd>
          <dd className="note">4 alunos, com nome e telefone</dd>
        </div>
      </dl>
      <Net className="text-night" />
    </section>
  );
}
