import { Refusal } from "../../refusal";

/**
 * Some rules only the database can hold when two requests come at once. What it refuses, known by the name of the rule,
 * becomes an answer; anything else goes on as an error, without telling anyone what it was.
 */
export async function refusing<T>(rules: Record<string, Refusal["erro"]>, save: () => PromiseLike<T>): Promise<T> {
  try {
    return await save();
  } catch (error) {
    const { constraint_name: rule = "" } = ((error as Error).cause ?? error) as { constraint_name?: string };
    const refusal = Object.hasOwn(rules, rule) ? rules[rule] : undefined;
    throw refusal ? new Refusal(refusal) : error;
  }
}
