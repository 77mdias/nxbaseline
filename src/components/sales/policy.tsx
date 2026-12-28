import type { ReactNode } from "react";
import { EMAIL } from "./links";

/** The approved text of version landing-2026-12-v2, word for word. Any change to it needs a new version. */
export const POLICY: { id: string; title: string; body: ReactNode }[] = [
  {
    id: "responsavel",
    title: "Quem é o responsável",
    body: (
      <>
        <p>
          <strong>61.750.284 WILLIAM HENRIQUE MOREIRA DIAS</strong>, CNPJ 61.750.284/0001-28, Presidente Prudente/SP.
          NxBaseline é um produto da marca Nexa.
        </p>
        <p>
          Para falar sobre os seus dados: <a href={`mailto:${EMAIL}`}>{EMAIL}</a>.
        </p>
      </>
    ),
  },
  {
    id: "dados",
    title: "Quais dados e para quê",
    body: (
      <>
        <p>
          Seu nome, o nome da arena, a cidade, o estado, a quantidade de quadras e um contato, que pode ser WhatsApp ou
          e-mail. Se você preferir escrever direto para o nosso e-mail, valem as mesmas regras.
        </p>
        <p>
          Usamos esses dados só para responder ao seu pedido e conversar sobre a entrada da sua arena no NxBaseline. Não
          mandamos propaganda, não vendemos os dados e não criamos perfil seu. Se você chegou por um link de
          divulgação nosso, o nome da divulgação, como "instagram", vai junto com o pedido, só para sabermos qual
          divulgação funciona.
        </p>
        <p>
          A base legal é o atendimento a um pedido seu, antes de um possível contrato (LGPD, art. 7º, V). Sem um contato,
          não temos como responder. Para o nome da divulgação, a base é o nosso interesse legítimo em saber de onde vêm os
          pedidos (art. 7º, IX), e você pode pedir para não usarmos.
        </p>
        <p>O formulário é para quem cuida de uma arena e tem 18 anos ou mais. Não envie dados de alunos.</p>
      </>
    ),
  },
  {
    id: "quem-recebe",
    title: "Quem recebe",
    body: (
      <>
        <ul>
          <li>
            <strong>Cloudflare</strong>, que hospeda a página e entrega o seu pedido por e-mail.
          </li>
          <li>
            <strong>Google</strong>, que guarda a caixa de e-mail onde o pedido chega.
          </li>
          <li>
            <strong>Meta</strong>, só se a conversa for pelo WhatsApp.
          </li>
        </ul>
        <p>
          Na nossa equipe, só leem o pedido as pessoas que vão responder. Também entregamos dados quando a lei ou uma ordem
          judicial obriga.
        </p>
      </>
    ),
  },
  {
    id: "fora-do-brasil",
    title: "Dados fora do Brasil",
    body: (
      <p>
        Cloudflare, Google e Meta são empresas dos Estados Unidos. Os seus dados podem ser guardados ou passar por lá e por
        outros países, pelo tempo descrito abaixo e só para receber e responder ao pedido. Isso é necessário para atender
        você (LGPD, art. 33, IX). A conexão com a página é cifrada, e a nossa caixa de e-mail exige uma segunda confirmação
        para entrar. Cada empresa também segue a própria política de privacidade.
      </p>
    ),
  },
  {
    id: "prazo",
    title: "Por quanto tempo",
    body: (
      <p>
        Apagamos o pedido e a conversa <strong>6 meses depois do último contato</strong>, e no máximo{" "}
        <strong>12 meses depois do envio</strong>. Se você pedir antes, apagamos antes. Se a sua arena virar cliente, os
        dados passam para o contrato, que terá as próprias regras.
      </p>
    ),
  },
  {
    id: "direitos",
    title: "Seus direitos",
    body: (
      <p>
        Você pode pedir para confirmar se temos dados seus, ver, corrigir, receber uma cópia ou apagar. Também pode saber
        com quem compartilhamos e se opor ao uso. É de graça: escreva para o e-mail acima. Respondemos em até 15 dias. Se
        não ficar satisfeito, reclame à Agência Nacional de Proteção de Dados (ANPD).
      </p>
    ),
  },
  {
    id: "cookies",
    title: "Cookies e visitas",
    body: (
      <p>
        Esta página não usa cookies, não mede visitas e não tem ferramenta de publicidade. O endereço de internet (IP) do
        seu aparelho é usado na hora do envio, só para barrar abuso, e nós não o guardamos. A Cloudflare pode registrar
        acessos para proteger a rede dela.
      </p>
    ),
  },
  {
    id: "mudancas",
    title: "Mudanças",
    body: (
      <p>
        Se esta política mudar, a versão e a data mudam no alto da página. Se a mudança afetar um pedido já enviado,
        avisamos pelo contato que você deixou.
      </p>
    ),
  },
];
