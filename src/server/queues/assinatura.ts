import type { TaskHandler } from "./task";

/** Not built yet: failing sends the message to the dead-letter queue instead of losing it. */
export const assinatura: TaskHandler = async () => {
  throw new Error("not implemented");
};
