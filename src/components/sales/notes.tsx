import { Icon } from "../ui/icon";

export function UnderConstruction() {
  return (
    <p className="notice">
      <Icon name="clock" />
      <span>
        <b>Em construção.</b> Estamos montando o NxBaseline e vamos abrir para as primeiras arenas.
      </span>
    </p>
  );
}

/** Opens each band that describes the product, so that its title can stay in the present. */
export function HowItWillWork() {
  return (
    <p className="future">
      <Icon name="clock" />
      Como vai funcionar
    </p>
  );
}

export function Terms() {
  return (
    <p className="terms">
      <b>Vai custar R$ 299 por mês.</b> 30 dias de teste quando a sua arena entrar, sem cartão.
    </p>
  );
}

export function AiImageNote() {
  return <p className="ai-image">Imagem ilustrativa gerada por IA</p>;
}
