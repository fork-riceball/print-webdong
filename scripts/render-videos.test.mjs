// Run with: node --test scripts/render-videos.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  computeHash,
  frameHtml,
  highlightCode,
  validateScript,
  VISUAL_TYPES,
} from "./render-videos.mjs";

const scene = (visual) => ({
  id: "s1",
  chapter: "Intro",
  headline: "Hello",
  narration: "Narration.",
  visual,
});

test("every visual type renders from JSON content alone", () => {
  const visuals = [
    { type: "title", sub: "sub" },
    { type: "compare", rows: [{ left: "a", right: "b", note: "n" }] },
    { type: "buttons", label: "Go", items: [{ name: "WEB" }, { name: "APP", color: "#f00" }] },
    { type: "cards", items: [{ title: "T", text: "x" }] },
    { type: "diagram", boxes: [{ label: "L", title: "B", text: "t", dark: true }], ends: ["E"] },
    { type: "code", code: 'const x = "y"; // hi', keywords: ["const"], highlight: "const x" },
    { type: "table", headers: ["A", "B"], rows: [["1", "2"]], sub: "s" },
    { type: "flow", steps: [{ title: "One", text: "t" }] },
    { type: "outputs", items: [{ name: "a.txt", code: "x" }] },
    { type: "list", items: ["one"], sub: "s" },
  ];
  assert.deepEqual(visuals.map((v) => v.type).sort(), [...VISUAL_TYPES].sort());
  for (const visual of visuals) {
    const script = { slug: "any-new-article", scenes: [scene(visual)] };
    validateScript(script);
    assert.match(frameHtml(0, script.scenes[0], 1), /Hello/);
  }
});

test("unknown visual type errors and lists supported types", () => {
  assert.throws(
    () => validateScript({ slug: "x", scenes: [scene({ type: "pie-chart" })] }),
    /unknown visual type "pie-chart".*title, compare/s,
  );
});

test("missing required content field errors by name", () => {
  assert.throws(
    () => validateScript({ slug: "x", scenes: [scene({ type: "table", headers: ["A"] })] }),
    /visual type "table" requires "rows"/,
  );
});

test("highlightCode colors keys, strings, comments, keywords", () => {
  const html = highlightCode('{"k": "v"} // note\nmessage Foo {}', ["message"]);
  assert.match(html, /<span class=k>&quot;k&quot;<\/span>:/);
  assert.match(html, /<span class=s>&quot;v&quot;<\/span>/);
  assert.match(html, /<span class=c>\/\/ note<\/span>/);
  assert.match(html, /<span class=k>message<\/span>/);
});

test("hash changes when JSON content changes", () => {
  const a = { slug: "x", scenes: [scene({ type: "title" })] };
  const b = structuredClone(a);
  b.scenes[0].headline = "Changed";
  assert.notEqual(computeHash(a), computeHash(b));
});
