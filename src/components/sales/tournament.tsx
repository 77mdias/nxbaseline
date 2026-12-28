import { Net } from "../ui/net";
import { ExampleTag } from "../ui/tag";
import { AiImageNote, HowItWillWork } from "./notes";

export function Tournament() {
  return (
    <section aria-labelledby="t7" className="band band-night tournament on-night" id="torneios">
      <div className="photo">
        <div className="frame">
          {/* The framework image writes a `style` attribute, which the Content-Security-Policy blocks. */}
          {/* oxlint-disable-next-line nextjs/no-img-element */}
          <img alt="" height={1125} loading="lazy" src="/landing/rede-a-noite.webp" width={2000} />
        </div>
        <HowItWillWork />
        <h2 className="ds-text-h-section" id="t7">
          Torneio sem planilha,
          <br />
          <em>do link à final.</em>
        </h2>
        <p className="ds-text-lede lede">
          Você vai criar as categorias e mandar um link. Em torneio aberto, a dupla vai se inscrever e pagar sem precisar de
          conta.
        </p>
        <AiImageNote />
      </div>
      <p className="ribbon">
        <b>Inscrições abertas</b>
        <span>Etapa de Verão, dupla feminina C. Restam 3 vagas.</span>
        <ExampleTag />
      </p>
      <div className="bracket">
        <div className="semis">
          <div className="match">
            <p className="when">
              <b>Semifinal, Quadra 1</b>
              <span>encerrado</span>
            </p>
            <div className="ds-match">
              <span className="won">Bruna M. e Carol T.</span>
              <span className="won">6</span>
              <span>Júlia P. e Nanda R.</span>
              <span>3</span>
            </div>
          </div>
          <div className="match live">
            <p className="when">
              <b>Ao vivo, Quadra 2</b>
              <span>começou 9h30</span>
            </p>
            <div className="ds-match">
              <span>Lia F. e Paula S.</span>
              <span>4</span>
              <span>Renata B. e Sol A.</span>
              <span>4</span>
            </div>
          </div>
        </div>
        <div className="match final">
          <p className="when">
            <b>Final, Quadra 1</b>
            <span>11h</span>
          </p>
          <div className="ds-match">
            <span>Bruna M. e Carol T.</span>
            <span />
            <span className="open">Quem vencer na Quadra 2</span>
            <span />
          </div>
        </div>
        <ul className="proofs">
          <li>
            <b>Pix pago no prazo garante a vaga</b>Sem pagamento em 24 horas, a vaga volta.
          </li>
          <li>
            <b>Tabela montada para você</b>Com a hora prevista para acabar antes de confirmar.
          </li>
          <li>
            <b>Placar no celular de quem joga</b>Cada dupla vai achar os próprios jogos.
          </li>
        </ul>
      </div>
      <Net className="text-night" />
    </section>
  );
}
