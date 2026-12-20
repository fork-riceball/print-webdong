// Run with: node --test scripts/render-videos.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { computeHash, frameHtml, parseScenes, validateVideo } from "./render-videos.mjs";

const html = `<!doctype html><html><head><style>.x{color:red}</style></head><body>
<section data-scene="hook" data-chapter="Intro"><h1>Hello</h1><style>.y{}</style></section>
<section data-scene="deep" data-chapter="Deep"><section><p>nested</p></section></section>
</body></html>`;

test("parseScenes extracts scenes, nested sections, and top-level styles", () => {
  const { scenes, styles } = parseScenes(html);
  assert.equal(scenes.length, 2);
  assert.equal(scenes[0].id, "hook");
  assert.equal(scenes[0].chapter, "Intro");
  assert.match(scenes[0].html, /<h1>Hello<\/h1>/);
  assert.match(scenes[1].html, /nested/);
  assert.match(styles, /\.x\{color:red\}/);
  assert.doesNotMatch(styles, /\.y/); // per-scene style stays in the scene
});

test("unclosed scene errors by id", () => {
  assert.throws(
    () => parseScenes('<section data-scene="a" data-chapter="A"><p>x'),
    /scene "a": <section> is never closed/,
  );
});

test("validateVideo requires narration per scene, unique ids, no orphans", () => {
  const { scenes } = parseScenes(html);
  validateVideo(scenes, { hook: "Hi.", deep: "Deep." });
  assert.equal(scenes[0].narration, "Hi.");
  assert.throws(
    () => validateVideo(parseScenes(html).scenes, { hook: "Hi." }),
    /"deep" has no narration/,
  );
  assert.throws(
    () => validateVideo(parseScenes(html).scenes, { hook: "a", deep: "b", ghost: "c" }),
    /"ghost" has no matching/,
  );
  const dup = parseScenes(
    '<section data-scene="a" data-chapter="A"></section><section data-scene="a" data-chapter="B"></section>',
  ).scenes;
  assert.throws(() => validateVideo(dup, { a: "x" }), /duplicate scene id "a"/);
  const noChapter = parseScenes('<section data-scene="a"></section>').scenes;
  assert.throws(() => validateVideo(noChapter, { a: "x" }), /missing data-chapter/);
});

test("frameHtml wraps scene body in renderer chrome", () => {
  const { scenes, styles } = parseScenes(html);
  const frame = frameHtml(
    0,
    scenes[0],
    2,
    { brand: { mark: "M", name: "N", suffix: "S" } },
    "CSS",
    styles,
  );
  assert.match(frame, /<body class=frame>/);
  assert.match(frame, /01 \/ Intro/);
  assert.match(frame, /<h1>Hello<\/h1>/);
  assert.match(frame, /class=progress style='width:50%'/);
  assert.match(frame, /<style>CSS<\/style>/);
});

test("hash changes with scenes, narration, or theme", () => {
  const base = { scenesHtml: html, narration: { hook: "a" }, themeCss: "css" };
  assert.notEqual(computeHash(base), computeHash({ ...base, scenesHtml: `${html} ` }));
  assert.notEqual(computeHash(base), computeHash({ ...base, narration: { hook: "b" } }));
  assert.notEqual(computeHash(base), computeHash({ ...base, themeCss: "css2" }));
});
