/** "12 de março", as in the arena, whatever the clock of the device says. */
export const day = (moment: string) =>
  new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "long", timeZone: "America/Sao_Paulo" }).format(new Date(moment));
