import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Install } from "@/components/shell/install";
import { countVisit, isTimeToInvite, stayQuiet } from "@/lib/install";

const ARENA = { slug: "arena-exemplo", nome: "Arena Exemplo" };
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const START = Date.UTC(2027, 2, 12, 12);
const invite = () => screen.queryByRole("heading", { name: "Ponha a Arena Exemplo na tela inicial." });

/** What the browser says when the page can be installed. */
function offer(outcome: "accepted" | "dismissed" = "accepted") {
  const event = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), { prompt: vi.fn<() => Promise<{ outcome: string }>>(async () => ({ outcome })) });
  act(() => void dispatchEvent(event));
  return event;
}

const secondVisit = () => localStorage.setItem("arena-exemplo:instalar", JSON.stringify({ visits: 1, last: Date.now() - DAY, quietUntil: 0 }));

beforeEach(() => localStorage.clear());
afterEach(() => {
  act(() => void dispatchEvent(new Event("appinstalled")));
  vi.restoreAllMocks();
});

describe("when it is time", () => {
  it("is from the second visit on, and a visit is not a page", () => {
    expect(isTimeToInvite("arena-exemplo", START)).toBe(false);
    countVisit("arena-exemplo", START);
    countVisit("arena-exemplo", START + 20 * MINUTE);
    expect(isTimeToInvite("arena-exemplo", START + 45 * MINUTE)).toBe(false);
    expect(isTimeToInvite("arena-exemplo", START + 51 * MINUTE)).toBe(true);
    countVisit("arena-exemplo", START + 51 * MINUTE);
    expect(isTimeToInvite("arena-exemplo", START + 52 * MINUTE)).toBe(true);
    expect(isTimeToInvite("quadra-modelo", START + 52 * MINUTE)).toBe(false);
  });

  it("comes back 30 days after a no", () => {
    countVisit("arena-exemplo", START);
    stayQuiet("arena-exemplo", START + DAY);
    expect(isTimeToInvite("arena-exemplo", START + 30 * DAY)).toBe(false);
    expect(isTimeToInvite("arena-exemplo", START + 31 * DAY)).toBe(true);
  });

  it("keeps only a count and dates, with the arena in the name", () => {
    countVisit("arena-exemplo", START);
    expect(Object.entries(localStorage)).toEqual([["arena-exemplo:instalar", JSON.stringify({ visits: 1, last: START, quietUntil: 0 })]]);
  });

  it("is never, without storage", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });
    expect(isTimeToInvite("arena-exemplo")).toBe(false);
    expect(() => {
      countVisit("arena-exemplo");
      stayQuiet("arena-exemplo");
    }).not.toThrow();
  });
});

describe("the invite", () => {
  it("does not show in the first visit, and holds the one of the browser", () => {
    render(<Install arena={ARENA} />);
    expect(offer().defaultPrevented).toBe(true);
    expect(invite()).toBeNull();
  });

  it("waits for the browser, asks it once, and goes away when the person accepts", async () => {
    secondVisit();
    render(<Install arena={ARENA} />);
    expect(invite()).toBeNull();
    const event = offer();
    expect(invite()).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Instalar" }));
    expect(event.prompt).toHaveBeenCalledOnce();
    expect(invite()).toBeNull();
    expect(isTimeToInvite("arena-exemplo")).toBe(true);
  });

  it("also shows when the browser said so before the screen was ready", () => {
    secondVisit();
    offer();
    render(<Install arena={ARENA} />);
    expect(invite()).toBeTruthy();
  });

  it.each([
    ["here", "Agora não"],
    ["in the question of the browser", "Instalar"],
  ])("a no %s is quiet for 30 days", async (_, button) => {
    secondVisit();
    render(<Install arena={ARENA} />);
    offer("dismissed");
    await userEvent.click(screen.getByRole("button", { name: button }));
    expect(invite()).toBeNull();
    expect(isTimeToInvite("arena-exemplo", Date.now() + 29 * DAY)).toBe(false);
    expect(isTimeToInvite("arena-exemplo", Date.now() + 31 * DAY)).toBe(true);
  });

  it("in an iPhone tells the way, without a button that would do nothing", () => {
    secondVisit();
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)");
    render(<Install arena={ARENA} />);
    expect(invite()).toBeTruthy();
    expect(screen.getByText("Toque em Compartilhar e em Adicionar à Tela de Início.")).toBeTruthy();
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual(["Agora não"]);
  });

  it("never shows inside the app", () => {
    secondVisit();
    vi.spyOn(window, "matchMedia").mockImplementation((query) => ({ matches: query === "(display-mode: standalone)" }) as MediaQueryList);
    render(<Install arena={ARENA} />);
    offer();
    expect(invite()).toBeNull();
  });
});
