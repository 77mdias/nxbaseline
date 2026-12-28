import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import HomePage from "@/app/(sales)/page";
import PrivacyPage from "@/app/(sales)/privacidade/page";
import { ContactForm } from "@/components/sales/contact-form";
import { DrawStrokes } from "@/components/sales/draw-strokes";
import { EMAIL } from "@/components/sales/links";
import { PixDemo } from "@/components/sales/pix-demo";
import { Score } from "@/components/sales/score";
import { SectionNav } from "@/components/sales/section-nav";
import { Stroke } from "@/components/sales/stroke";

/** The simulated DOM has no layout: nothing comes into view. */
class NothingInView {
  observe() {}
  unobserve() {}
  disconnect() {}
}

/** Everything observed comes into view at once. */
class EverythingInView extends NothingInView {
  constructor(private readonly tell: (entries: { isIntersecting: boolean; target: Element }[]) => void) {
    super();
  }
  override observe(target?: Element) {
    if (target) queueMicrotask(() => act(() => this.tell([{ isIntersecting: true, target }])));
  }
}

const reduceMotion = (matches: boolean) => vi.stubGlobal("matchMedia", () => ({ matches }));

beforeEach(() => vi.stubGlobal("IntersectionObserver", NothingInView));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe.each([
  ["the landing", HomePage],
  ["/privacidade", PrivacyPage],
])("the HTML of %s", (_, Page) => {
  const html = renderToString(<Page />);

  it("has a target for every link inside the page", () => {
    document.body.innerHTML = html;
    const targets = Array.from(document.querySelectorAll('a[href^="#"]'), (link) => link.getAttribute("href")?.slice(1) ?? "");
    expect(targets.length).toBeGreaterThan(0);
    expect(targets.filter((id) => id !== "top" && !document.getElementById(id))).toEqual([]);
  });

  it("has nothing the Content-Security-Policy blocks", () => {
    expect(html).not.toMatch(/\sstyle=|<style|<script/);
  });
});

it("without JavaScript, the landing shows the number and how the demonstration ends", () => {
  document.body.innerHTML = renderToString(<HomePage />);
  for (const text of ["24.750", "R$ 25.000", "Liberada", "Marina pagou."]) expect(document.body.textContent).toContain(text);
  expect(document.querySelector<HTMLButtonElement>("form [type=submit]")?.disabled).toBe(true);
});

it("says how to write to us only when the form cannot work", () => {
  const notice = /<noscript>(.*?)<\/noscript>/.exec(renderToString(<HomePage />))?.[1] ?? "";
  expect(notice).toContain(`href="mailto:${EMAIL}"`);
  expect(notice.replaceAll(/<[^>]*>/g, "")).toBe(
    `Este formulário precisa do JavaScript ligado no navegador. Se preferir, escreva para ${EMAIL}.`,
  );
  const { container } = render(<ContactForm />);
  expect(container.textContent).toContain("Pedir contato");
  expect(container.textContent).not.toContain("precisa do JavaScript");
});

it("the policy says its version, and has the mark that stops the publishing until there is a date", () => {
  expect(renderToString(<PrivacyPage />)).toContain(">Versão landing-2026-12-v2, vigente desde [data da publicação].<");
});

describe("the demonstration", () => {
  it("goes back to the start when the script runs, without a hydration error", async () => {
    const error = vi.fn<(problem: unknown) => void>();
    document.body.innerHTML = `<div>${renderToString(<PixDemo />)}</div>`;
    const root = await act(async () => hydrateRoot(document.body.firstElementChild as Element, <PixDemo />, { onRecoverableError: error }));
    expect(screen.getByRole("button", { name: "Pagar R$ 250,00" })).toBeTruthy();
    expect(error).not.toHaveBeenCalled();
    act(() => root.unmount());
  });

  it("pays, reaches the other two screens and starts over", async () => {
    reduceMotion(true);
    const user = userEvent.setup();
    render(<PixDemo />);
    await user.click(screen.getByRole("button", { name: "Pagar R$ 250,00" }));
    expect((await screen.findByText("Liberada")).textContent).toBe("Liberada");
    expect(screen.getByText("R$ 25.000")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("a comissão do Caio foi liberada");
    await user.click(screen.getByRole("button", { name: "Ver de novo" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Pagar R$ 250,00" }));
    expect(screen.getByText("R$ 24.750")).toBeTruthy();
  });
});

it("the ball flies to the manager and then to the teacher, and each screen waits for it", async () => {
  reduceMotion(false);
  const flights = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  const animate = vi.fn<(...options: unknown[]) => { finished: Promise<void> | undefined }>();
  for (const { promise } of flights) animate.mockReturnValueOnce({ finished: promise });
  vi.spyOn(HTMLElement.prototype, "animate").mockImplementation(animate as never);
  render(<PixDemo />);
  await userEvent.click(screen.getByRole("button", { name: "Pagar R$ 250,00" }));
  expect(screen.getByText("R$ 24.750")).toBeTruthy();
  await act(async () => flights[0]?.resolve());
  expect(screen.getByText("R$ 25.000")).toBeTruthy();
  expect(screen.getByText("Aguardando pagamento")).toBeTruthy();
  await act(async () => flights[1]?.resolve());
  expect(screen.getByText("Liberada")).toBeTruthy();
});

describe.each([
  ["with motion", false],
  ["with reduced motion", true],
])("what moves when it comes into view, %s", (_, reduced) => {
  beforeEach(() => {
    vi.stubGlobal("IntersectionObserver", EverythingInView);
    reduceMotion(reduced);
  });

  it("the number rolls, or just stays there", async () => {
    const { container } = render(<Score value="24.750" />);
    await act(async () => {});
    expect(container.querySelectorAll(".digit > span")).toHaveLength(reduced ? 0 : 5);
    expect(container.querySelector(".sr-only")?.textContent).toBe("24.750");
  });

  it("the stroke below the screen is drawn, or was never hidden", async () => {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({ top: innerHeight + 1 } as DOMRect);
    const { container } = render(
      <>
        <Stroke path="M0 0H9" viewBox="0 0 9 9" />
        <DrawStrokes />
      </>,
    );
    await act(async () => {});
    expect(container.querySelector("svg")?.getAttribute("data-stroke")).toBe(reduced ? "" : "drawn");
  });
});

it("the menu closes when the person touches anything else", async () => {
  const user = userEvent.setup();
  render(
    <>
      <SectionNav />
      <a href="#contato">Quero conhecer</a>
    </>,
  );
  const menu = screen.getByRole("button", { name: "Menu" });
  for (const name of ["Quero conhecer", "Planos"]) {
    await user.click(menu);
    expect(menu.getAttribute("aria-expanded")).toBe("true");
    await user.click(screen.getByRole("link", { name }));
    expect(menu.getAttribute("aria-expanded")).toBe("false");
  }
});

it("the menu opens with the keyboard, closes with Esc and gives the focus back", async () => {
  const user = userEvent.setup();
  render(<SectionNav />);
  const menu = screen.getByRole("button", { name: "Menu" });
  await user.tab();
  await user.keyboard("{Enter}");
  expect(menu.getAttribute("aria-expanded")).toBe("true");
  await user.tab();
  expect(document.activeElement).toBe(screen.getByRole("link", { name: "Pix na hora" }));
  await user.keyboard("{Escape}");
  expect(menu.getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement).toBe(menu);
});
