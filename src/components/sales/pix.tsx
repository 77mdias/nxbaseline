import { Net } from "../ui/net";
import { HowItWillWork } from "./notes";
import { PixDemo } from "./pix-demo";

export function Pix() {
  return (
    <section aria-labelledby="t3" className="band band-night on-night" id="pix">
      <HowItWillWork />
      <h2 className="ds-text-h-section" id="t3">
        Um Pix, <em>três telas.</em>
      </h2>
      <p className="ds-text-lede lede">
        Toque em Pagar no celular da aluna e acompanhe o que vai mudar para o gestor e para o professor.
      </p>
      <PixDemo />
      <Net className="text-night" />
    </section>
  );
}
