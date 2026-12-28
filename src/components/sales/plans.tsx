import { ButtonLink } from "../ui/button";
import { Icon } from "../ui/icon";
import { ExampleTag } from "../ui/tag";

const INCLUDES = [
  "Alunos sem limite",
  "Pix e cartão com baixa sozinha",
  "Turmas, presença e chamada",
  "Comissão e repasse",
  "Carteirinha e check-in de sócio",
  "Torneios com inscrição paga",
  "Treinos e evolução do aluno",
  "Caixa com planilha para baixar",
];

export function Plans() {
  return (
    <section aria-labelledby="t9" className="band band-sand" id="planos">
      <h2 className="ds-text-h-section" id="t9">
        Quanto vai custar. <em>Sem porcentagem para o NxBaseline.</em>
      </h2>
      <div className="plans">
        <article className="plan plan-pro">
          <h3>Pro</h3>
          <p className="price">
            <strong>
              <small>R$</small>299
            </strong>
            <span>
              por mês,
              <br />
              uma unidade
            </span>
          </p>
          <p className="trial">
            <b>Em construção.</b> Quando a sua arena entrar, 30 dias de teste a partir da primeira cobrança, sem cartão. O
            teste vai no máximo até 60 dias depois de os pagamentos serem liberados para você.
          </p>
          <h4>O que o Pro vai ter</h4>
          <ul className="includes">
            {INCLUDES.map((item) => (
              <li key={item}>
                <Icon name="check" />
                {item}
              </li>
            ))}
          </ul>
          <ButtonLink href="#contato">Quero conhecer</ButtonLink>
          <p className="mt-3.5 text-[16px]">Depois de entrar, você vai poder cancelar quando quiser.</p>
          <div className="leaves-out">
            <h4>Fica fora da primeira versão</h4>
            <p>Reserva avulsa de quadra, bar e estoque, nota fiscal e mensagem automática no WhatsApp.</p>
          </div>
        </article>
        <div className="column">
          <article className="plan plan-premium">
            <h3>Premium</h3>
            <p>
              <ExampleTag>Planejado para depois do Pro</ExampleTag>
            </p>
            <p className="price">
              <strong>
                <small>R$</small>449
              </strong>
              <span>
                preço previsto,
                <br />
                até 3 unidades
              </span>
            </p>
            <p>
              Vai ter tudo do Pro, com um acesso só para trocar de unidade e ver a soma das três. Cada uma vai manter
              quadras, caixa e conta de recebimento separados.
            </p>
          </article>
          <div className="bill">
            <h3>
              A conta inteira <span className="ml-2"><ExampleTag /></span>
            </h3>
            <dl>
              <div>
                <dt>Plano Pro</dt>
                <dd>R$ 299,00</dd>
              </div>
              <div>
                <dt>Asaas, 80 pagamentos por Pix a R$ 1,99</dt>
                <dd>R$ 159,20</dd>
              </div>
              <div>
                <dt>Asaas, 20 no cartão a R$ 7,97</dt>
                <dd>R$ 159,40</dd>
              </div>
              <div className="sum">
                <dt>Total no mês</dt>
                <dd>R$ 617,60</dd>
              </div>
            </dl>
            <p>
              Conta com 100 mensalidades de R$ 250. A tarifa é do Asaas, por conta da arena, cobrada por ele a cada
              pagamento: R$ 1,99 no Pix; R$ 0,49 mais 2,99% no cartão. Tabela consultada em dezembro de 2026.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
