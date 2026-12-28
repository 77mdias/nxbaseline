import { Logo } from "../ui/logo";
import { PRIVACY_PAGE, SECTIONS } from "./links";

export function Footer() {
  return (
    <footer className="band-night footer on-night">
      <div>
        <Logo on="night" />
        <p>Gestão para arenas de beach tennis, futevôlei, vôlei de praia e padel. Um produto da Nexa, em construção.</p>
        <p className="mt-3">
          61.750.284 WILLIAM HENRIQUE MOREIRA DIAS
          <br />
          CNPJ 61.750.284/0001-28, Presidente Prudente/SP
        </p>
        <a href="mailto:jean.77mdiasdev@gmail.com">jean.77mdiasdev@gmail.com</a>
      </div>
      <div>
        {SECTIONS.map(({ id, label }) => (
          <a href={`#${id}`} key={id}>
            {label}
          </a>
        ))}
      </div>
      <div>
        <a href={PRIVACY_PAGE}>Política de Privacidade</a>
      </div>
    </footer>
  );
}
