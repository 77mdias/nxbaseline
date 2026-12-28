import { Icon } from "../ui/icon";
import { Net } from "../ui/net";

const QUESTIONS = [
  {
    question: "Já dá para usar?",
    answer: "Ainda não. O sistema está em construção. Deixe o contato, e a gente avisa quando a sua arena puder entrar.",
  },
  {
    question: "O dinheiro passa por vocês?",
    answer:
      "Não. Vai cair na conta Asaas da sua arena. Se a sua mensalidade com a gente atrasar, o aluno vai continuar pagando por até 60 dias. Depois disso, encerramos o acesso. O dinheiro é sempre seu.",
  },
  {
    question: "Meu aluno precisa instalar alguma coisa?",
    answer:
      "Não. Ele vai abrir o link no navegador do celular e pagar. Se quiser, vai poder pôr o ícone na tela inicial e usar como aplicativo.",
  },
  {
    question: "E quem só paga em dinheiro?",
    answer:
      "Você vai dar baixa na hora e escrever o motivo. Vai ficar registrado quem recebeu, o valor vai entrar no caixa e o Pix daquele mês será cancelado.",
  },
  {
    question: "E aluno menor de idade?",
    answer:
      "O responsável vai receber um link, autorizar e ficar com a cobrança no nome dele. Antes disso, a matrícula não vai começar. O menor não vai ver valor nem pagar.",
  },
  {
    question: "O professor vê quanto a arena fatura?",
    answer: "Não. Ele vai ver as próprias turmas, os alunos dele e o próprio fechamento.",
  },
  {
    question: "Aluno pagou depois do repasse. E a comissão?",
    answer:
      "Vai entrar no próximo fechamento, marcada com o mês de origem. O professor não perde e você não refaz a conta.",
  },
  {
    question: "Vai servir para quais esportes?",
    answer: "Beach tennis, futevôlei, vôlei de praia e padel. Categorias e fundamentos avaliados são os que você escrever.",
  },
  {
    question: "Vocês cobram porcentagem?",
    answer:
      "Não. Você vai pagar só a mensalidade do plano. A tarifa de cada Pix ou cartão é do Asaas e sai da conta da arena. No cartão, ela inclui uma porcentagem.",
  },
  {
    question: "Se eu sair, levo meus dados?",
    answer: "Vai levar, em planilha. O acesso vai continuar até o fim do período já pago.",
  },
];

export function Questions() {
  return (
    <section aria-labelledby="t10" className="band band-sand questions">
      <div className="cols-5-7">
        <h2 className="ds-text-h-section" id="t10">
          O que o dono <em>pergunta primeiro</em>
        </h2>
        <div>
          {QUESTIONS.map(({ question, answer }, index) => (
            <details key={question} open={index === 0}>
              <summary>
                {question}
                <Icon className="size-6" name="plus" />
              </summary>
              <p>{answer}</p>
            </details>
          ))}
        </div>
      </div>
      <Net className="text-bg" />
    </section>
  );
}
