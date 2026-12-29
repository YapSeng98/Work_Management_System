// The Lumen kit and the no-flash theme, checked on the files themselves (npm test, so CI runs it before each deploy).
// A plain .mjs outside src/: the app's tsconfig has no Node types, and Vitest reads CSS imports as empty.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { pickTheme } from "../src/lib/theme.ts";

const APP = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => (existsSync(join(APP, rel)) ? readFileSync(join(APP, rel)) : Buffer.alloc(0)); // a missing file reads as empty, so each check fails on its own
const sha1 = (rel) => createHash("sha1").update(read(rel)).digest("hex");
const STYLES = join(APP, "src/styles");
const allCss = readdirSync(STYLES, { recursive: true }).map(String).filter((f) => f.endsWith(".css"));
const layer = read("src/styles/lumen-layer.css").toString();
const brief = read("src/styles/brief.css").toString();
const main = read("src/main.tsx").toString();
const html = read("index.html").toString();

// Lumen v1, byte for byte the Planner's and the Knowledge app's (mock README, 2026-12-24).
const PINNED = [
  ["src/styles/lumen/tokens.css", "8bed1b32562601bd777c095771ffd791a03b9f9e"],
  ["src/styles/lumen/lumen.css", "53138361a2e434fe4b2fa2f245fe3cf3d214b2a7"],
  ["src/styles/lumen/shell.css", "4b4703bab363ba2087fa71e11381b85913e0f56a"],
  ["src/styles/lumen/fonts/inter.woff2", "f11d729bb0a4d8350d2ea3d0fc062cf6ef2d5298"],
  ["src/styles/lumen/fonts/sora.woff2", "93f322133a56cd58cb13fd9d3e3555426875e255"],
];

describe("the Lumen kit", () => {
  it("is byte-identical to the shared copies", () => {
    for (const [file, want] of PINNED) expect(sha1(file), file).toBe(want);
  });

  it("loads fonts from the app only: no font host or other outside URL in any stylesheet", () => {
    const css = allCss.map((f) => readFileSync(join(STYLES, f), "utf8")).join("\n");
    expect(allCss.length).toBeGreaterThanOrEqual(5);
    expect(css).not.toMatch(/https?:\/\//);
    expect(css).not.toMatch(/fonts\.googleapis|fonts\.gstatic/);
  });

  it("keeps the shared parts in the lumen layer and the resets in lumen-guard, never unlayered", () => {
    expect(layer).toContain("@import './lumen/lumen.css' layer(lumen);");
    expect(layer).toContain("@import './lumen/shell.css' layer(lumen);");
    const guard = brief.match(/@layer lumen-guard \{([\s\S]*?)\n\}/)?.[1] ?? "";
    expect(guard).toMatch(/\.stage::after \{ content: none;/); // no starfield
    expect(brief.replace(guard, "")).not.toMatch(/\.stage::after/);
    expect(main.indexOf("lumen-layer.css")).toBeLessThan(main.indexOf("lumen/tokens.css"));
    expect(main.indexOf("lumen/tokens.css")).toBeLessThan(main.indexOf("brief.css"));
  });

  it("sets the theme in a head script before the module (no flash), with the same rule as pickTheme", () => {
    const head = html.slice(0, html.indexOf("</head>"));
    expect(head).toMatch(/localStorage\.getItem\('dbrief_theme'\)/);
    expect(head).toMatch(/setAttribute\('data-theme'/);
    expect(html.indexOf("data-theme")).toBeLessThan(html.indexOf('type="module"'));
    expect(html).toMatch(/<html lang="en">/);
    expect(html).toMatch(/<div class="stage" aria-hidden="true"><\/div>/);
    // pickTheme: the saved choice, else the device's (dark unless the device asks for light)
    expect([pickTheme("dark", true), pickTheme("light", false), pickTheme(null, true), pickTheme(null, false), pickTheme("odd", true)]).toEqual([
      "dark",
      "light",
      "light",
      "dark",
      "light",
    ]);
  });

  it("names only test files that exist in the stylesheets' comments", () => {
    const named = allCss.flatMap((f) => [...readFileSync(join(STYLES, f), "utf8").matchAll(/\b(?:src|tests)\/[\w./-]+\.test\.[cm]?[jt]sx?\b/g)].map((m) => [f, m[0]]));
    expect(named.length).toBeGreaterThan(0);
    for (const [f, rel] of named) expect(existsSync(join(APP, rel)), `${f} names ${rel}`).toBe(true);
  });
});

describe("src/quadrant.ts", () => {
  it("exports nothing the app doesn't use", () => {
    const src = join(APP, "src");
    const others = readdirSync(src, { recursive: true }).map(String).filter((f) => /\.tsx?$/.test(f) && f !== "quadrant.ts").map((f) => readFileSync(join(src, f), "utf8")).join("\n");
    const names = [...read("src/quadrant.ts").toString().matchAll(/^export const (\w+)/gm)].map((m) => m[1]);
    expect(names.length).toBeGreaterThan(0);
    for (const n of names) expect(new RegExp(`\\b${n}\\b`).test(others), `${n} is imported somewhere`).toBe(true);
  });
});
