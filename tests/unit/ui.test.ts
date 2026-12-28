import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Button, ButtonLink } from "@/components/ui/button";
import { RadioField, SelectField, TextField } from "@/components/ui/field";
import { Icon } from "@/components/ui/icon";
import { Logo } from "@/components/ui/logo";
import { ExampleTag, StatusTag } from "@/components/ui/tag";

const html = (element: ReactElement) => renderToStaticMarkup(element);
/** The opening tag of the first `name` element. */
const tag = (markup: string, name: string) => new RegExp(`<${name}\\b[^>]*>`).exec(markup)?.[0] ?? "";
const attribute = (openingTag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(openingTag)?.[1];
const textOf = (markup: string, id: string) =>
  new RegExp(`<p[^>]*\\sid="${id}"[^>]*>(.*?)</p>`).exec(markup)?.[1]?.replace(/<[^>]+>/g, "");
/** What a screen reader gets: the text without the `aria-hidden` parts. */
const spoken = (markup: string) => markup.replace(/<(\w+)[^>]*aria-hidden="true"[^>]*>.*?<\/\1>/g, "").replace(/<[^>]+>/g, "");

const options = [
  { value: "whatsapp", label: "WhatsApp" },
  { value: "email", label: "E-mail" },
];

describe("fields", () => {
  it.each([
    ["input", (props: object) => createElement(TextField, { label: "Cidade", name: "cidade", ...props })],
    ["select", (props: object) => createElement(SelectField, { label: "Cidade", name: "cidade", ...props })],
    ["fieldset", (props: object) => createElement(RadioField, { label: "Cidade", name: "cidade", options, ...props })],
  ])("%s: the error and the help belong to the field", (element, field) => {
    const wrong = html(field({ error: "Escreva a cidade.", help: "Onde fica a arena." }));
    const control = tag(wrong, element);
    expect(attribute(control, "aria-invalid")).toBe("true");
    expect(attribute(control, "aria-describedby")?.split(" ").map((id) => textOf(wrong, id))).toEqual([
      "Escreva a cidade.",
      "Onde fica a arena.",
    ]);

    const right = tag(html(field({})), element);
    expect(right).not.toMatch(/aria-(?:invalid|describedby)=/);
  });

  it.each([
    ["input", TextField],
    ["select", SelectField],
  ])("%s: the label names the field, and what the form needs reaches it", (element, component) => {
    const markup = html(createElement<Parameters<typeof TextField>[0]>(component as typeof TextField, { label: "Cidade", name: "cidade", required: true }));
    const control = tag(markup, element);
    expect(attribute(control, "id")).toBeTruthy();
    expect(attribute(tag(markup, "label"), "for")).toBe(attribute(control, "id"));
    expect(attribute(control, "name")).toBe("cidade");
    expect(control).toContain("required");
  });

  it("two fields on one page never share an id", () => {
    const fields = ["nome", "cidade"].map((name) => createElement(TextField, { key: name, label: name, name, error: "Confira." }));
    const ids = html(createElement("form", null, fields)).match(/\sid="[^"]+"/g) ?? [];
    expect(ids).toHaveLength(4);
    expect(new Set(ids).size).toBe(4);
  });

  it("the options are native radios of one group, all within reach of the keyboard", () => {
    const markup = html(createElement(RadioField, { label: "Por onde?", name: "tipo", options, defaultValue: "whatsapp", required: true }));
    const radios = markup.match(/<input[^>]*>/g) ?? [];
    expect(radios.map((radio) => [attribute(radio, "type"), attribute(radio, "name"), attribute(radio, "value")])).toEqual([
      ["radio", "tipo", "whatsapp"],
      ["radio", "tipo", "email"],
    ]);
    expect(radios.map((radio) => radio.includes("checked"))).toEqual([true, false]);
    expect(radios.every((radio) => radio.includes(" required"))).toBe(true);
    expect(attribute(tag(markup, "fieldset"), "aria-required")).toBe("true");
    expect(markup).not.toMatch(/tabindex|<input[^>]*(?:\bhidden\b|disabled)/i);
    expect(markup).toMatch(/<legend[^>]*>Por onde\?<\/legend>/);
  });
});

const submit = (sending?: boolean) => html(createElement(Button, { type: "submit", sending, sendingLabel: "Entrando" }, "Entrar"));

describe("button", () => {
  it("cannot submit again while sending", () => {
    expect(tag(submit(true), "button")).toMatch(/\sdisabled=""/);
    expect(tag(submit(false), "button")).not.toMatch(/\sdisabled=""/);
  });

  it("holds both texts and names itself by the current one", () => {
    const button = (sending?: boolean) => /<button.*<\/button>/.exec(submit(sending))?.[0] ?? "";
    for (const markup of [button(true), button(false)]) expect(markup).toMatch(/Entrar<.*Entrando</);
    expect(spoken(button(false))).toBe("Entrar");
    expect(spoken(button(true))).toBe("Entrando");
    expect(submit()).not.toMatch(/Entrando|<output/);
  });

  it("announces the sending in a region that is already on the page", () => {
    expect(submit(false)).toMatch(/<output[^>]*><\/output>/);
    expect(submit(true)).toMatch(/<output[^>]*>Entrando<\/output>/);
  });

  it("submits a form only when asked to, and a link stays a link", () => {
    expect(attribute(tag(html(createElement(Button, null, "Menu")), "button"), "type")).toBe("button");
    expect(attribute(tag(html(createElement(ButtonLink, { href: "#contato" }, "Quero conhecer")), "a"), "href")).toBe("#contato");
  });
});

describe("accessible names", () => {
  it.each(["light", "night", "accent"] as const)("the logo on %s says the product name", (on) =>
    expect(attribute(html(createElement(Logo, { on })), "alt")).toBe("NxBaseline"),
  );

  it("an icon is decoration until it gets a label", () => {
    expect(attribute(html(createElement(Icon, { name: "menu" })), "aria-hidden")).toBe("true");
    const named = html(createElement(Icon, { name: "menu", label: "Menu" }));
    expect([attribute(named, "role"), attribute(named, "aria-label"), attribute(named, "aria-hidden")]).toEqual(["img", "Menu", undefined]);
  });

  it("a status is read as words, not as color or icon", () => {
    expect(spoken(html(StatusTag({ status: "late", children: "Atrasado 7 dias" })))).toBe("Atrasado 7 dias");
    expect(spoken(html(createElement(ExampleTag)))).toBe("Exemplo");
  });
});
