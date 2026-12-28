import { ContactForm } from "./contact-form";
import { Terms } from "./notes";

export function Contact() {
  return (
    <section aria-labelledby="t11" className="band band-ball contact on-accent" id="contato">
      <h2 className="ds-text-h-section" id="t11">
        Traga a sua arena.
      </h2>
      <p className="ds-text-lede lede">
        Conte o tamanho da arena e deixe um contato. A gente mostra as telas, conta em que ponto está e quando a sua arena
        pode entrar.
      </p>
      <ContactForm />
      <Terms />
    </section>
  );
}
