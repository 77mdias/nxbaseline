import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import { markNexaAccount } from "../../scripts/nexa-account";
import { ownerUrl } from "../db/connection";
import { nexaBrowser } from "./client";
import { codeFor } from "./mail";
import { enter, PASSWORD } from "./people";

vi.mock("@/server/email", async (original) => ({ ...(await original()), sendEmailTo: (await import("./mail")).mail }));

it("lets the person of a new Nexa account make the password, and then asks for the second factor", async () => {
  const email = `${randomUUID()}+nexa@exemplo.example`;
  await markNexaAccount(ownerUrl, email);
  // No password opens it before.
  expect((await enter(nexaBrowser(), email, PASSWORD)).status).toBe(401);
  expect((await nexaBrowser().call("POST /senha/codigo", { body: { email } })).status).toBe(200);
  const made = await nexaBrowser().call("POST /senha/nova", { body: { como: "codigo", email, codigo: codeFor(email), senha: PASSWORD } });
  expect(made).toMatchObject({ status: 200, body: { passo: "segundo_fator", configurado: false } });
  expect((await enter(nexaBrowser(), email, PASSWORD)).body).toEqual({ passo: "segundo_fator", configurado: false });
});
