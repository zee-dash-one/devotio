import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/** Joins the bodies of every `@media` block whose query is `query` (a sheet may repeat the same breakpoint). */
function mediaBlock(css: string, query: string): string {
  const marker = `@media (${query})`;
  const bodies: string[] = [];
  for (let at = css.indexOf(marker); at >= 0; at = css.indexOf(marker, at + 1)) {
    const open = css.indexOf("{", at);
    let depth = 0;
    for (let i = open; i < css.length; i++) {
      if (css[i] === "{") depth++;
      if (css[i] === "}" && --depth === 0) { bodies.push(css.slice(open + 1, i)); break; }
    }
  }
  expect(bodies.length, `${marker} missing`).toBeGreaterThan(0);
  return bodies.join("\n");
}

const read = (name: string) => readFileSync(resolve(__dirname, "styles", name), "utf8");

/** jsdom has no layout, so these guard the CSS rules behind the small-phone overflow fix. */
describe("small phone layout (Bible controls and floating buttons)", () => {
  const bible = read("bible.css");

  it("keeps the chapter column flexible so previous/next never leave the screen", () => {
    const mobile = mediaBlock(bible, "max-width: 640px");
    expect(mobile).toMatch(/\.bible-controls\s*{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s+auto/);
    expect(mobile).not.toMatch(/grid-template-columns:\s*1fr\s+\d+px/);
  });

  it("stacks book and chapter on very narrow screens", () => {
    const narrow = mediaBlock(bible, "max-width: 420px");
    expect(narrow).toMatch(/\.bible-controls\s*{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s*;/);
  });

  it("stacks both floating buttons on the right edge of phones, clear of the top controls", () => {
    const mobile = mediaBlock(bible, "max-width: 640px");
    expect(mobile).toMatch(/\.bible-picker-return\s*{[^}]*top:\s*auto/);
    expect(mobile).toMatch(/\.bible-picker-return\s*{[^}]*right:\s*max\(16px/);
    expect(mobile).toMatch(/\.bible-picker-return\s*{[^}]*bottom:\s*calc\(var\(--mobile-nav-height/);
    expect(mobile).not.toMatch(/\.bible-picker-return\s*{[^}]*left:/);
  });

  it("tucks the buttons to a sliver but never an open Peregrino", () => {
    const mobile = mediaBlock(bible, "max-width: 640px");
    expect(mobile).toMatch(/data-floating="tucked"\][^{]*:not\(\[aria-expanded="true"\]\)\s*{[^}]*translate:/);
  });

  it("keeps the Peregrino dock above the return button", () => {
    const zOf = (css: string, selector: string) =>
      Number(new RegExp(`${selector}\\s*{[^}]*z-index:\\s*(\\d+)`).exec(css)?.[1]);
    expect(zOf(read("editorial.css"), "\\.peregrino-dock")).toBeGreaterThan(zOf(bible, "\\.bible-picker-return"));
  });
});
