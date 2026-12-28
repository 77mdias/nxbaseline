/**
 * Each page is a file of its own, without the data `next/link` would ask for: the links between them
 * are plain `<a>`, with a full load.
 */
export const HOME_PAGE = "/";
export const PRIVACY_PAGE = "/privacidade";

export const EMAIL = "jean.77mdiasdev@gmail.com";

/** The bands of the landing that the menu and the footer point to. */
export const SECTIONS = [
  { id: "pix", label: "Pix na hora" },
  { id: "professores", label: "Professores" },
  { id: "torneios", label: "Torneios" },
  { id: "planos", label: "Planos" },
];
