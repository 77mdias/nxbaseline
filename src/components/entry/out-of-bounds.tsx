import { ButtonLink } from "../ui/button";
import { EntryFrame } from "./entry-frame";

/** Every page that cannot open: the reason in one line and the way out. */
export const OutOfBounds = ({ reason, start = "/entrar" }: { reason: string; start?: string }) => (
  <EntryFrame title="Bola fora.">
    <p className="ds-text-lede">{reason}</p>
    <div>
      <ButtonLink href={start}>Ir para o início</ButtonLink>
    </div>
  </EntryFrame>
);
