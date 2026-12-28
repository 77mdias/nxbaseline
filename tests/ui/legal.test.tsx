import { render, screen, within } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import SystemPolicyPage, { metadata as policyHead } from "@/app/privacidade/sistema/page";
import TermsPage, { metadata as termsHead } from "@/app/termos/page";

describe.each([
  ["/privacidade/sistema", SystemPolicyPage, policyHead, "Política de Privacidade do NxBaseline", "Versão sistema-"],
  ["/termos", TermsPage, termsHead, "Termos de Uso", "Versão rascunho-termos-"],
])("%s", (_, Page, head, title, version) => {
  const html = renderToString(<Page />);

  it("has one title, then only sections, each one in the summary by its name", () => {
    render(<Page />);
    expect(screen.getAllByRole("heading", { level: 1 }).map(({ textContent }) => textContent)).toEqual([title]);
    expect(screen.queryAllByRole("heading").filter(({ tagName }) => !/^H[12]$/.test(tagName))).toEqual([]);
    const summary = within(screen.getByRole("navigation", { name: "Seções desta página" })).getAllByRole("link");
    const sections = screen.getAllByRole("region").map((section) => [`#${section.id}`, within(section).getByRole("heading", { level: 2 }).textContent]);
    expect(summary.map((link) => [link.getAttribute("href"), link.textContent])).toEqual(sections);
    expect(sections.map(([, name]) => Number.parseInt(name ?? "", 10))).toEqual(sections.map((__, index) => index + 1));
  });

  it("stays out of the search engines for as long as it has no date", () => {
    expect(html).toContain(`>${version}`);
    expect(head.robots).toEqual(html.includes("[data da publicação]") ? { index: false, follow: false } : undefined);
  });

  it("has nothing left of what is only for a later stage, nor what the Content-Security-Policy blocks", () => {
    expect(html).not.toMatch(/[{}]|rascunho\.|Isto é um rascunho|a confirmar| [.,;]/);
    expect(html).not.toMatch(/\sstyle=|<style|<script/);
  });
});

it("the terms lead to the policy of the app, and not to the one of the landing", () => {
  render(<TermsPage />);
  expect(screen.getByRole("link", { name: "Política de Privacidade" }).getAttribute("href")).toBe("/privacidade/sistema");
});

it("every cell of a table carries the name of its column, for the screen where the head does not fit", () => {
  render(<SystemPolicyPage />);
  const tables = screen.getAllByRole("table").filter((table) => within(table).queryAllByRole("columnheader").length > 0);
  expect(tables).toHaveLength(4);
  for (const table of tables) {
    const head = within(table).getAllByRole("columnheader").map(({ textContent }) => textContent);
    for (const row of within(table).getAllByRole("row").slice(1)) {
      expect(Array.from(row.children, (cell) => cell.getAttribute("data-column"))).toEqual(head);
    }
  }
});
