import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import tokens from "../../design-system/tokens.json" with { type: "json" };

/** `--name: value` of the first block after `selector`. */
function valuesAfter(css: string, selector: string): Record<string, string> {
  const start = css.indexOf(selector);
  expect(start).toBeGreaterThan(-1);
  const block = css.slice(css.indexOf("{", start) + 1, css.indexOf("}", start));
  return Object.fromEntries([...block.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name = "", value = ""]) => [name, value]));
}

const theme = readFileSync("src/app/app-theme.css", "utf8");

it("the dark theme by the device has the values of tokens.json, all of them and no other", () => {
  const { color, shadow } = tokens.theme.dark;
  const expected = Object.fromEntries(
    Object.entries({ color, shadow }).flatMap(([group, values]) => Object.entries(values).map(([name, value]) => [`--${group}-${name}`, value])),
  );
  expect(valuesAfter(theme, ':root:has([data-theme="auto"])')).toEqual(expected);
  expect(valuesAfter(readFileSync("design-system/tokens.css", "utf8"), '[data-theme="dark"]')).toEqual(expected);
});

it("only follows the device, and only where the app says so", () => {
  expect(theme.replaceAll(/\/\*[\s\S]*?\*\//g, "").match(/[^\s{}][^{};]*(?=\{)/g)?.map((rule) => rule.trim())).toEqual([
    "@layer components",
    "@media (prefers-color-scheme: dark)",
    ':root:has([data-theme="auto"])',
  ]);
});
