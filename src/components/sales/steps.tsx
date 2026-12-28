import { Net } from "../ui/net";

const STEPS = [
  {
    title: "A gente vai abrir a sua arena",
    text: "Você vai receber um endereço próprio e o acesso de gestor. A conta Asaas da arena será ligada aqui, para o dinheiro cair direto nela.",
  },
  {
    title: "Você vai cadastrar a rotina",
    text: "Quadras, professores com a comissão, turmas, planos e alunos. Cada aluno vai receber o próprio acesso.",
  },
  {
    title: "A primeira cobrança vai sair",
    text: "Só aí vão começar os 30 dias de teste. Se ela demorar, o teste vai no máximo até 60 dias depois de os pagamentos serem liberados para você.",
  },
];

export function Steps() {
  return (
    <section aria-labelledby="t8" className="band band-warm">
      <h2 className="ds-text-h-section" id="t8">
        Quando chegar a sua vez
      </h2>
      <p className="ds-text-lede lede">
        Primeiro você deixa um contato, e a gente responde em até 1 dia útil. Ainda não há data para a sua arena entrar.
      </p>
      <ol className="steps">
        {STEPS.map(({ title, text }, index) => (
          <li key={title}>
            <span aria-hidden className="number">
              {index + 1}
            </span>
            <h3>{title}</h3>
            {text}
          </li>
        ))}
      </ol>
      <Net className="text-night" />
    </section>
  );
}
