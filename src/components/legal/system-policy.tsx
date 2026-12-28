import { SUPPORT_CONTACT } from "@/lib/support";
import { type LegalText, Table } from "./legal-page";

/** The approved text of version sistema-2026-12-v1, word for word. Any change to it needs a new version. */
export const SYSTEM_POLICY: LegalText = {
  title: "Política de Privacidade do NxBaseline",
  intro: (
    <>
      <h2>Em resumo</h2>
      <ul>
        <li>Usamos os seus dados para a sua arena organizar aulas, turmas e acessos.</li>
        <li>Quem decide sobre os seus dados na arena é a arena. Nós os guardamos para ela.</li>
        <li>Não vendemos dados, não mostramos propaganda e não treinamos inteligência artificial com eles.</li>
        <li>Menor de 18 anos só com a autorização do responsável.</li>
        <li>Você pode ver, corrigir, copiar ou apagar os seus dados, de graça.</li>
      </ul>
    </>
  ),
  sections: [
    {
      id: "quem-cuida",
      title: "1. Quem cuida dos seus dados",
      body: (
        <>
          <Table
            head={["Dados", "Quem decide", "Com quem falar"]}
            rows={[
              [
                <><strong>Na arena:</strong> cadastro, turmas, presença</>,
                "A sua arena",
                <>A recepção ou o contato de privacidade da arena, em <strong>Minha conta</strong></>,
              ],
              [
                <>
                  <strong>Da sua conta:</strong> como você entra, registro das entradas, aceite dos termos e medição de
                  uso
                </>,
                "Nós",
                "O contato abaixo",
              ],
            ]}
          />
          <p>
            <strong>Nós</strong> somos <strong>61.750.284 WILLIAM HENRIQUE MOREIRA DIAS</strong>, CNPJ
            61.750.284/0001-28, Presidente Prudente/SP. O NxBaseline é um produto da marca Nexa.
          </p>
          <p>
            Encarregado dos dados: <strong>Jean Carlos Moreira Dias</strong>.
            Contato: <a href={`mailto:${SUPPORT_CONTACT}`}>{SUPPORT_CONTACT}</a>.
          </p>
          <p>
            A resposta sai de <strong>nxbaseline@gmail.com</strong>, a caixa onde a mensagem chega. Nunca pedimos a sua
            senha nem um código.
          </p>
          <p>Pediu para um e era com o outro? Encaminhamos, e você não precisa pedir de novo.</p>
          <p>
            <strong>A conta é uma só.</strong> Com e-mail confirmado, a mesma conta serve em mais de uma arena. Uma
            arena não vê que você usa outra, nem os dados que você tem lá.
          </p>
        </>
      ),
    },
    {
      id: "dados",
      title: "2. Quais dados e para quê",
      body: (
        <>
          <Table
            head={["Dados", "Para quê", "Base na LGPD"]}
            rows={[
              [
                "Nome, e-mail e telefone",
                "Cadastro, entrada no sistema e contato sobre as aulas",
                "Contrato (art. 7º, V)",
              ],
              ["Senha", "Entrar. Guardamos só um código que não permite descobrir a senha", "Contrato (art. 7º, V)"],
              [
                "Se tem 18 anos ou mais. Data de nascimento, só do menor",
                "Saber quando é preciso um responsável",
                "Contrato e proteção do menor (arts. 7º, V, e 14)",
              ],
              [
                'Turma, plano, horários, presença e resposta "Vou" ou "Não vou"',
                "Organizar as aulas",
                "Contrato (art. 7º, V)",
              ],
              ["Entrada na arena, se você é sócio", "Controlar o uso do plano", "Contrato (art. 7º, V)"],
              [
                "Aceite dos termos e das autorizações, com data e endereço de internet (IP)",
                "Provar o que foi combinado",
                "Defesa de direitos (art. 7º, VI)",
              ],
              [
                "Data, hora e IP de cada entrada",
                "A lei obriga a guardar",
                "Obrigação legal (art. 7º, II; Marco Civil, art. 15)",
              ],
              [
                "Quem fez cada mudança importante, como tornar alguém gestor",
                "Segurança e prestação de contas",
                "Interesse legítimo (art. 7º, IX)",
              ],
              [
                "O que você escreve para nós, com o seu endereço de e-mail",
                "Responder e cumprir o seu pedido",
                "Contrato e obrigação legal (art. 7º, V e II)",
              ],
              [
                "Contagem de uso das telas, sem nome e sem ligação com a sua conta",
                "Saber o que funciona e melhorar",
                "Interesse legítimo (art. 7º, IX)",
              ],
            ]}
          />
          <p><strong>De onde vêm:</strong> de você, da sua arena, que faz o cadastro, ou do seu responsável.</p>
          <p>
            <strong>Não pedimos</strong> dado de saúde, religião ou opinião, nem cópia de documento. Se alguém cadastrar
            algo assim sobre você, peça para apagar.
          </p>
          <p>
            Quando a base é o interesse legítimo, você pode se opor. A contagem de uso não guarda quem você é, mas em
            uma arena pequena o perfil, como "professor", pode apontar para poucas pessoas.
          </p>
        </>
      ),
    },
    {
      id: "quem-ve",
      title: "3. Quem vê",
      body: (
        <>
          <ul>
            <li>
              <strong>O gestor da arena</strong> vê o seu cadastro, as turmas e a presença. Não vê a senha que você
              criou.
            </li>
            <li>
              <strong>O professor</strong> vê o nome e a presença dos alunos das turmas dele. Não vê telefone nem
              e-mail.
            </li>
            <li><strong>Outros alunos</strong> não veem a sua presença.</li>
            <li>
              <strong>Nós:</strong> só quem mantém o sistema alcança o banco de dados, e só para corrigir uma falha ou
              atender a um pedido.
            </li>
          </ul>
        </>
      ),
    },
    {
      id: "quem-recebe",
      title: "4. Quem mais recebe",
      body: (
        <>
          <ul>
            <li><strong>Databricks (Neon)</strong>, que guarda o banco de dados, em São Paulo.</li>
            <li>
              <strong>Cloudflare</strong>, que hospeda o sistema, protege a rede e entrega os e-mails. Ela guarda por 31
              dias o registro de cada mensagem enviada ou recebida: endereços, assunto e data.
            </li>
            <li>
              <strong>Google</strong>, que guarda a caixa de e-mail do nosso contato. Só recebe o que você escrever para
              nós.
            </li>
            <li><strong>Autoridades</strong>, quando a lei ou uma ordem judicial obriga.</li>
          </ul>
          <p>Mais ninguém. Se um fornecedor mudar, esta página muda antes.</p>
        </>
      ),
    },
    {
      id: "menores",
      title: "5. Menores de 18 anos",
      body: (
        <>
          <ul>
            <li>
              <strong>A matrícula só começa com a autorização</strong> da mãe, do pai, do tutor ou do guardião judicial.
              Ela é separada dos Termos de Uso e pode ser retirada quando o responsável quiser.
            </li>
            <li>
              <strong>Usamos só o necessário para as aulas:</strong> nome, nascimento, turma, horários e presença.
            </li>
            <li><strong>Menor de 12 anos</strong> não tem conta. Quem usa é o responsável.</li>
            <li>
              <strong>De 12 a 17 anos,</strong> só entra se o responsável liberar, e ele pode desligar quando quiser. O
              menor não vê valores e não paga.
            </li>
            <li>
              <strong>O responsável vê</strong> tudo o que o menor vê e pode pedir cópia, correção ou exclusão no lugar
              dele.
            </li>
            <li>
              <strong>Nada de propaganda,</strong> nem perfil para isso. Foto, vídeo e divulgação do nome pedem outra
              autorização.
            </li>
            <li>
              <strong>Aos 18 anos,</strong> a pessoa passa a decidir sobre os próprios dados, e o acesso do responsável
              acaba no mesmo dia.
            </li>
          </ul>
        </>
      ),
    },
    {
      id: "fora-do-brasil",
      title: "6. Dados fora do Brasil",
      body: (
        <>
          <p>
            O banco de dados fica em <strong>São Paulo</strong>. Mas a Databricks, a Cloudflare e o Google são empresas
            dos <strong>Estados Unidos</strong>, e os dados podem passar por lá, ou ser acessados de lá e de outros
            países.
          </p>
          <Table
            rows={[
              [
                "O que pode sair",
                "Os dados da seção 2, na medida em que cada empresa precisa para prestar o serviço",
              ],
              [
                "Para quê",
                "Guardar o banco e as cópias de segurança, hospedar o sistema, entregar e receber e-mails, dar suporte e proteger a rede",
              ],
              [
                "Para onde",
                <>
                  Estados Unidos; países onde a Databricks tem empresas,
                  na <a href="https://www.databricks.com/legal/databricks-subprocessors">lista dela</a>; e as redes da
                  Cloudflare e do Google, que ficam em vários países
                </>,
              ],
              ["Por quanto tempo", "Os prazos da seção 7"],
              [
                "O que permite",
                "Cumprir o contrato com você e as obrigações da lei, como responder aos seus pedidos (LGPD, art. 33, IX). Para menor, também a autorização separada do responsável (art. 33, VIII)",
              ],
              [
                "Quem responde",
                "A arena e nós, perante você. A Databricks e a Cloudflare seguem o contrato de proteção de dados que têm conosco. O Google segue a política dele",
              ],
              [
                "Proteção",
                "Conexão cifrada, dados de cada arena separados no banco e segundo fator na nossa equipe",
              ],
            ]}
          />
          <p>
            O Brasil tem cláusulas próprias para esses contratos. Pedimos a adoção delas à Databricks e à Cloudflare
            e <strong>ainda não tivemos a confirmação</strong>. Quando houver resposta, contamos aqui. Você pode pedir
            mais informações pelo contato da seção 1.
          </p>
        </>
      ),
    },
    {
      id: "prazo",
      title: "7. Por quanto tempo",
      body: (
        <>
          <Table
            head={["Dados", "Prazo"]}
            rows={[
              ["Cadastro, turma e presença", "Enquanto você estiver na arena e por mais 12 meses"],
              ["Entradas do sócio na arena", "12 meses"],
              ["Sua conta", "Enquanto você usar. Sem acesso a nenhuma arena, apagamos em até 12 meses"],
              ["Registro das entradas, com IP", "6 meses"],
              ["Aceites e autorizações", "5 anos depois que você sair"],
              ["Registro de mudanças importantes", "12 meses"],
              ["Mensagens comuns para o nosso contato", "12 meses depois da última"],
              [
                "Pedidos sobre dados, conta ou bloqueio, com a resposta",
                "5 anos depois da resposta, para provar que cumprimos",
              ],
              ["Contagem de uso", "13 meses"],
              ["Cópias de segurança", "Somem em até 35 dias"],
            ]}
          />
          <p>
            Pediu para apagar antes? Apagamos, menos o que a lei manda guardar. Nesse caso, dizemos o que ficou, por quê
            e até quando. Para não trazer os seus dados de volta com uma cópia de segurança, guardamos por cerca de 60
            dias só um número, sem o seu nome.
          </p>
          <p>Se a sua arena deixar o NxBaseline, ela tem 30 dias para baixar os dados. Depois, eles são apagados.</p>
        </>
      ),
    },
    {
      id: "direitos",
      title: "8. Seus direitos",
      body: (
        <>
          <p>De graça, você pode pedir para:</p>
          <ul>
            <li>saber se temos dados seus, ver e receber uma cópia;</li>
            <li>corrigir o que está errado;</li>
            <li>apagar, ou parar de usar o que não é necessário;</li>
            <li>saber com quem compartilhamos;</li>
            <li>retirar uma autorização;</li>
            <li>se opor a um uso;</li>
            <li>pedir que uma pessoa reveja uma decisão automática.</li>
          </ul>
          <p>
            <strong>Como pedir:</strong> na recepção, no contato de privacidade da arena ou pelo contato da seção 1.
            Conferimos se é você, sem pedir foto de documento. Se você mandar uma, apagamos. Respondemos em
            até <strong>15 dias</strong>.
          </p>
          <p>
            Não ficou satisfeito? Reclame à <a href="https://www.gov.br/anpd">Agência Nacional de Proteção de Dados
            (ANPD)</a>.
          </p>
        </>
      ),
    },
    {
      id: "cookies",
      title: "9. Cookies",
      body: (
        <>
          <p>No app, usamos só dois, e nenhum serve para propaganda ou para seguir você em outros sites:</p>
          <Table
            head={["Cookie", "Para quê", "Quando some"]}
            rows={[
              [<><code>__Host-nx_sessao</code></>, "Manter você dentro do sistema", "Em 30 dias, ou ao sair"],
              [
                <><code>ultimo_acesso</code></>,
                "Lembrar a última arena e o último perfil, para aparecerem primeiro na lista",
                "Em 1 ano, ou ao sair",
              ],
            ]}
          />
          <p>Em aparelho dividido com outras pessoas, toque em <strong>Sair</strong>.</p>
        </>
      ),
    },
    {
      id: "seguranca",
      title: "10. Segurança",
      body: (
        <>
          <p>
            Usamos conexão cifrada, separamos os dados de cada arena no banco, limitamos as tentativas de senha e
            guardamos cópia diária. Nenhum sistema é infalível. Se um incidente puder causar risco relevante a você, a
            arena ou nós avisamos você e a ANPD em até <strong>3 dias úteis</strong>, com o que aconteceu e o que fazer.
          </p>
        </>
      ),
    },
    {
      id: "mudancas",
      title: "11. Mudanças",
      body: (
        <>
          <p>
            Se algo importante mudar, avisamos pelo menos 30 dias antes, por e-mail ou dentro do sistema. Quando a
            mudança precisar de autorização, pedimos antes. A versão e a data ficam no alto da página.
          </p>
        </>
      ),
    },
  ],
};
