import { SUPPORT_CONTACT } from "@/lib/support";
import type { LegalText } from "./legal-page";

const SYSTEM_POLICY_PAGE = "/privacidade/sistema";

/** The approved text of version termos-2026-12-v2, word for word. Any change to it needs a new version. */
export const TERMS: LegalText = {
  title: "Termos de Uso",
  intro: (
    <>
      <p>
        Estes termos valem para quem usa o NxBaseline: gestor, professor, aluno, sócio e responsável por aluno menor de
        idade. Quem paga pelo sistema é a arena: você não paga nada a nós.
      </p>
    </>
  ),
  sections: [
    {
      id: "quem-somos",
      title: "1. Quem somos",
      body: (
        <>
          <p>
            O NxBaseline é oferecido por <strong>61.750.284 WILLIAM HENRIQUE MOREIRA DIAS</strong>, CNPJ
            61.750.284/0001-28, Presidente Prudente/SP ("nós").
            Contato: <a href={`mailto:${SUPPORT_CONTACT}`}>{SUPPORT_CONTACT}</a>.
          </p>
        </>
      ),
    },
    {
      id: "sistema",
      title: "2. O que é o NxBaseline",
      body: (
        <>
          <p>
            É o sistema que a sua arena usa para organizar turmas, aulas e cadastros. <strong>As aulas, os horários, os
            preços e as regras são da arena, não nossos.</strong> Dúvida sobre aula, falta, reposição ou devolução se
            resolve com ela.
          </p>
        </>
      ),
    },
    {
      id: "conta",
      title: "3. Sua conta",
      body: (
        <>
          <ul>
            <li>A conta é só sua. Não empreste nem divida a senha.</li>
            <li>Informe dados verdadeiros e mantenha o seu e-mail atualizado: é por ele que você recupera o acesso.</li>
            <li>Quem entra só com telefone usa a conta em uma arena e recupera a senha na recepção.</li>
            <li>Para criar a conta e aceitar estes termos, você precisa ter 18 anos ou mais.</li>
            <li>
              De 12 a 17 anos, só entra quem tiver o acesso liberado pelo responsável, que pode desligar esse acesso
              quando quiser. Ao liberar, o responsável aceita estes termos também pelo menor e acompanha o uso. Menor de
              12 não tem conta: quem usa é o responsável.
            </li>
            <li>
              Desconfiou que alguém entrou na sua conta? Crie uma senha nova em <strong>Esqueci a senha</strong>: isso
              tira todos os aparelhos. Se você entra só com telefone, peça uma senha provisória na recepção. Depois,
              fale com a gente.
            </li>
          </ul>
        </>
      ),
    },
    {
      id: "uso",
      title: "4. Como usar",
      body: (
        <>
          <p>Você se compromete a:</p>
          <ul>
            <li>não entrar na conta de outra pessoa nem tentar ver dados que não são seus;</li>
            <li>não atrapalhar o funcionamento do sistema;</li>
            <li>não publicar nada ilegal, ofensivo ou que exponha outra pessoa;</li>
            <li>não usar os contatos do sistema para propaganda que a pessoa não pediu.</li>
          </ul>
          <p>
            <strong>Se você é gestor ou professor,</strong> vê dados de alunos, inclusive de menores. Use só para o
            trabalho na arena. Não copie para outro fim, não registre dado de saúde, religião ou opinião, e não publique
            foto ou vídeo em que um menor possa ser reconhecido. Só cadastre quem sabe que está sendo cadastrado e, no
            caso de menor, com a autorização do responsável.
          </p>
        </>
      ),
    },
    {
      id: "arena",
      title: "5. O que a arena pode fazer",
      body: (
        <>
          <p>
            A arena cadastra você, define o seu acesso e pode encerrá-lo. O gestor vê os seus dados naquela arena, mas
            não a senha que você criou, nem que você usa outra arena. Se ele gerar uma senha provisória para você, ela
            funciona uma vez e só serve para criar a sua.
          </p>
          <p>
            Se a arena deixar de usar o NxBaseline, o seu acesso nela acaba, e os dados dela são apagados no prazo da
            Política de Privacidade.
          </p>
        </>
      ),
    },
    {
      id: "bloqueio",
      title: "6. Quando podemos bloquear um acesso",
      body: (
        <>
          <p>
            Se alguém descumprir estes termos, avisamos e damos <strong>10 dias</strong> para corrigir. Só bloqueamos na
            hora quando houver risco para uma pessoa, para um menor ou para a segurança dos dados, ou quando a lei
            mandar.
          </p>
          <p>
            Nos dois casos explicamos o motivo. Você pode pedir que uma pessoa reveja a decisão, pelo contato do item 1,
            e respondemos em até <strong>10 dias</strong>. O bloqueio não tira o seu direito de pedir os seus dados.
          </p>
        </>
      ),
    },
    {
      id: "funcionamento",
      title: "7. Funcionamento",
      body: (
        <>
          <p>
            Cuidamos para o sistema ficar no ar e corrigimos falhas, mas ele pode parar por manutenção ou por problema
            de um fornecedor. Avisamos antes das paradas programadas. Podemos mudar ou tirar uma função; se isso afetar
            o seu uso, avisamos antes. Nada disso tira os direitos que a lei dá a você.
          </p>
        </>
      ),
    },
    {
      id: "seus-dados",
      title: "8. Seus dados",
      body: (
        <>
          <p>
            <strong>Da sua conta</strong> (como você entra e o registro das entradas) quem cuida somos nós. <strong>Dos
            seus dados na arena</strong> (cadastro, turmas, presença) quem decide é a arena, e nós os guardamos para
            ela. Você pode pedir a qualquer um dos dois: se não for com a gente, encaminhamos.
          </p>
          <p>
            A <a href={SYSTEM_POLICY_PAGE}>Política de Privacidade</a> diz quais dados usamos, para quê e como pedir
            cópia, correção ou exclusão. Aceitar estes termos não é autorizar o uso de dados: quando a lei pede
            autorização, perguntamos em separado.
          </p>
          <p>Não vendemos os seus dados nem os usamos para treinar inteligência artificial.</p>
        </>
      ),
    },
    {
      id: "encerrar",
      title: "9. Encerrar a conta",
      body: (
        <>
          <p>
            Você pode pedir para encerrar a conta quando quiser, pelo contato do item 1. Antes, conferimos se é você
            mesmo. Quem entra só com telefone também pode pedir na recepção: a arena tira o seu acesso e nos avisa para
            apagar a conta. Isso não cancela a sua matrícula nem o que você deve ou tem a receber da arena. Alguns
            registros ficam guardados pelo prazo que a lei manda, como explica a Política de Privacidade.
          </p>
        </>
      ),
    },
    {
      id: "responsabilidade",
      title: "10. Nossa responsabilidade",
      body: (
        <>
          <p>
            Respondemos pelos danos que o nosso serviço causar, como manda a lei. A arena responde pelas aulas, pela
            quadra, pelos preços e pelos torneios dela.
          </p>
          <p>O nome, a marca e o código do NxBaseline são nossos. O que você escreve no sistema continua seu.</p>
        </>
      ),
    },
    {
      id: "mudancas",
      title: "11. Mudanças nestes termos",
      body: (
        <>
          <p>
            Se algo importante mudar, avisamos pelo menos 30 dias antes, por e-mail ou dentro do sistema. Se a mudança
            reduzir um direito seu, ela só vale depois que você aceitar. Quem não concordar pode encerrar a conta.
            Mudança exigida pela lei ou urgente para a segurança pode valer antes, e avisamos na hora.
          </p>
        </>
      ),
    },
    {
      id: "lei",
      title: "12. Lei e foro",
      body: (
        <>
          <p>Vale a lei brasileira. Se precisar ir à Justiça, você pode usar a da sua cidade.</p>
        </>
      ),
    },
  ],
};
