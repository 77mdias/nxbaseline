const MINUTE = 60_000;
/** Without any page for this long, the next one is another visit. */
const VISIT_GAP = 30 * MINUTE;
const QUIET = 30 * 24 * 60 * MINUTE;

/** Only a count and two dates, under the address of the arena. */
type Memory = { visits: number; last: number; quietUntil: number };

const keyOf = (arena: string) => `${arena}:instalar`;
const write = (arena: string, memory: Memory) => localStorage.setItem(keyOf(arena), JSON.stringify(memory));

/** With this page already in the count. Throws where the browser has no storage for us. */
function remember(arena: string, now: number): Memory {
  const { visits = 0, last = 0, quietUntil = 0 } = (JSON.parse(localStorage.getItem(keyOf(arena)) ?? "{}") ?? {}) as Partial<Memory>;
  return { visits: now - last > VISIT_GAP ? visits + 1 : visits, last: now, quietUntil };
}

/** From the second visit on, and not in the 30 days after a no. Without storage, never. */
export function isTimeToInvite(arena: string, now = Date.now()): boolean {
  try {
    const { visits, quietUntil } = remember(arena, now);
    return visits > 1 && now >= quietUntil;
  } catch {
    return false;
  }
}

export function countVisit(arena: string, now = Date.now()): void {
  try {
    write(arena, remember(arena, now));
  } catch {
    // The page works the same without it.
  }
}

/** After "Agora não". */
export function stayQuiet(arena: string, now = Date.now()): void {
  try {
    write(arena, { ...remember(arena, now), quietUntil: now + QUIET });
  } catch {
    // The invite closes the same.
  }
}
