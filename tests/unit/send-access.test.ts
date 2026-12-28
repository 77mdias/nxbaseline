import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { sendAccess } from "@/lib/send-access";

const request = vi.fn<typeof fetch>();
beforeEach(() => vi.stubGlobal("fetch", request.mockImplementation(async () => Response.json({ ok: true }))));
afterEach(() => {
  vi.unstubAllGlobals();
  request.mockReset();
});

it("leaves the mode of the request alone: in the invite, `same-origin` makes Firefox send `Origin: null`, which the API refuses", async () => {
  await sendAccess("POST /sair");
  const [address, init] = request.mock.lastCall ?? [];
  expect(address).toBe("/api/v1/sair");
  expect(init?.method).toBe("POST");
  for (const option of ["mode", "referrer", "referrerPolicy", "credentials"]) expect(init).not.toHaveProperty(option);
});

it("fills in the names of the route, encoded", async () => {
  await sendAccess("POST /:arena/convites/:token/codigo", {}, { arena: "arena-exemplo", token: "a/b?c" });
  expect(request.mock.lastCall?.[0]).toBe("/api/v1/arena-exemplo/convites/a%2Fb%3Fc/codigo");
});
