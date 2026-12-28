import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import HomePage from "@/app/(sales)/page";
import PrivacyPage from "@/app/(sales)/privacidade/page";
import { PixDemo } from "@/components/sales/pix-demo";
import { SectionNav } from "@/components/sales/section-nav";

/** The simulated DOM has no layout: nothing comes into view. */
class NothingInView {
  observe() {}
  unobserve() {}
  disconnect() {}
}

beforeEach(() => vi.stubGlobal("IntersectionObserver", NothingInView));
afterEach(() => void vi.unstubAllGlobals());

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

it("the date of publication is one whole text, which the publish command looks for", () => {
  expect(renderToString(<PrivacyPage />)).toContain("vigente desde [data da publicação].<");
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
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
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
