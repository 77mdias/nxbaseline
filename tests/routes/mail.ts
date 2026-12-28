import { vi } from "vitest";

/* Each test file puts this in the place of `sendEmailTo`. Nothing here imports the app, which is what is being replaced. */

type Message = { to: string; subject: string; text: string };

export const mail = vi.fn<(env: unknown, message: Message) => Promise<void>>(async () => {});

/** The messages to one address, oldest first. */
export const mailTo = (address: string) => mail.mock.calls.map(([, message]) => message).filter(({ to }) => to === address);

/** The code in the last message to that address. */
export function codeFor(address: string): string {
  const code = /^\d{6}$/m.exec(mailTo(address).at(-1)?.text ?? "")?.[0];
  if (!code) throw new Error("no code was sent");
  return code;
}

/** A code that is not that one. */
export const otherThan = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, "0");
