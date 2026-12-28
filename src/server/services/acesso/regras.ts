import { Refusal } from "../../refusal";

const ruleOf = (error: unknown): string => (((error as Error).cause ?? error) as { constraint_name?: string }).constraint_name ?? "";

/**
 * Some rules only the database can hold when two requests come at once. What it refuses, known by the name of the rule,
 * becomes an answer; anything else goes on as an error, without telling anyone what it was.
 */
export async function refusing<T>(rules: Record<string, Refusal["erro"]>, save: () => PromiseLike<T>): Promise<T> {
  try {
    return await save();
  } catch (error) {
    const rule = ruleOf(error);
    const refusal = Object.hasOwn(rules, rule) ? rules[rule] : undefined;
    throw refusal ? new Refusal(refusal) : error;
  }
}

/**
 * For a transaction that waits for its turn and then voids invites. To the database, `now()` is when it began, so an
 * invite made while it waited is from the future, and `convites_ate_7_dias` refuses to touch it, even to void it. Nothing
 * was saved, so it starts again, now later than that invite.
 * shortcut: it gives up after 5 times; when the rule only looks at new invites, this function can go away.
 */
export async function inTurn<T>(run: () => Promise<T>): Promise<T> {
  for (let time = 1; ; time++) {
    try {
      return await run();
    } catch (error) {
      if (ruleOf(error) !== "convites_ate_7_dias" || time === 5) throw error;
    }
  }
}
