// Run with: node --test scripts/render-videos.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyReveals,
  audioToWav,
  captionCues,
  compositionHtml,
  computeHash,
  DEFAULT_CONFIG,
  loadConfig,
  loudnormArgs,
  objectKeys,
  onscreenTextLength,
  parseScenes,
  resolveLangConfig,
  splitSentences,
  ttsRequestBody,
  validateVideo,
} from "./render-videos.mjs";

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

test("compositionHtml emits timed scene, caption, and audio clips", () => {
  const { scenes, styles } = parseScenes(html);
  validateVideo(scenes, { hook: "Hi there. More.", deep: "Deep." });
  const timed = scenes.map((scene, i) => ({
    ...scene,
    duration: 10 + i * 5,
    audioDuration: 9.55 + i * 5,
    audioSrc: `assets/${scene.id}.wav`,
  }));
  const composition = compositionHtml(
    timed,
    { lang: "zh-tw", brand: { mark: "M", name: "N", suffix: "S" } },
    "/* <style> in a comment */ .x{}",
    styles,
  );
  assert.match(composition, /data-composition-id="main"/);
  assert.match(composition, /data-duration="25\.000"/);
  assert.match(composition, /data-no-timeline/);
  assert.match(
    composition,
    /id="scene-hook" class="clip frame" data-start="0\.000" data-duration="10\.000"/,
  );
  assert.match(
    composition,
    /id="scene-deep" class="clip frame" data-start="10\.000" data-duration="15\.000"/,
  );
  assert.match(composition, /id="audio-hook"[^>]*src="assets\/hook\.wav"/);
  assert.match(composition, /01 \/ Intro/);
  assert.match(composition, /class="clip caption"/);
  assert.doesNotMatch(composition, /<style> in a comment/);
});

test("captionCues times sentences proportionally within scenes", () => {
  const cues = captionCues([
    { id: "a", narration: "1234。56。", duration: 9 },
    { id: "b", narration: "x。", duration: 3 },
  ]);
  assert.equal(cues.length, 3);
  assert.equal(cues[0].start, 0);
  assert.ok(Math.abs(cues[1].start - 9 * (5 / 8)) < 1e-9);
  assert.equal(cues[2].start, 9);
  assert.equal(cues[2].end, 12);
});

test("hash changes with scenes, narration, theme, lang, or per-lang config", () => {
  const config = resolveLangConfig(DEFAULT_CONFIG, "zh-tw");
  const base = {
    scenesHtml: html,
    narration: { hook: "a" },
    lang: "zh-tw",
    config,
    themeCss: "css",
  };
  assert.notEqual(computeHash(base), computeHash({ ...base, scenesHtml: `${html} ` }));
  assert.notEqual(computeHash(base), computeHash({ ...base, narration: { hook: "b" } }));
  assert.notEqual(computeHash(base), computeHash({ ...base, themeCss: "css2" }));
  assert.notEqual(computeHash(base), computeHash({ ...base, lang: "en" }));
  assert.notEqual(
    computeHash(base),
    computeHash({ ...base, config: { ...config, voice: "Kore" } }),
  );
});

test("objectKeys puts lang between slug and hash", () => {
  assert.deepEqual(objectKeys("my-post", "en", "abc123"), {
    mp4: "videos/my-post/en/abc123.mp4",
    poster: "videos/my-post/en/abc123.jpg",
    vtt: "videos/my-post/en/abc123.vtt",
  });
});

test("resolveLangConfig merges global model/brand with per-lang voice/style", () => {
  const site = {
    defaultLang: "zh-tw",
    brand: { name: "B" },
    model: "m1",
    languages: {
      "zh-tw": { voice: "Orus", style: "tw style" },
      en: { voice: "Kore", style: "en style" },
    },
  };
  assert.deepEqual(resolveLangConfig(site, "en"), {
    lang: "en",
    brand: { name: "B" },
    model: "m1",
    voice: "Kore",
    style: "en style",
  });
  assert.equal(resolveLangConfig(site, "zh-tw").style, "tw style");
});

test("resolveLangConfig hard-errors on undefined language (no silent fallback)", () => {
  assert.throws(() => resolveLangConfig(DEFAULT_CONFIG, "ja"), /"ja" is not defined/);
  assert.throws(
    () => resolveLangConfig({ languages: { en: { voice: "Orus" } } }, "en"),
    /not defined/,
  );
});

test("loudnormArgs normalizes to -16 LUFS and resamples to 24 kHz", () => {
  const args = loudnormArgs("in.wav", "out.wav");
  assert.ok(args.includes("loudnorm=I=-16:TP=-1.5:LRA=11"));
  assert.equal(args[args.indexOf("-ar") + 1], "24000");
  assert.equal(args.at(-1), "out.wav");
});

test("splitSentences handles English terminators", () => {
  assert.deepEqual(splitSentences("Hello world. Next one! Really? Yes."), [
    "Hello world.",
    "Next one!",
    "Really?",
    "Yes.",
  ]);
  assert.deepEqual(splitSentences("第一句。第二句！"), ["第一句。", "第二句！"]);
});

test("ttsRequestBody puts style in speechMetadata, text verbatim (3.8 schema)", () => {
  const body = ttsRequestBody("旁白文字", { voice: "Orus", style: "Taipei accent" });
  const part = body.contents[0].parts[0];
  assert.equal(part.text, "旁白文字");
  assert.deepEqual(part.speechMetadata, { style: "Taipei accent" });
  assert.equal(body.generationConfig.speechConfig.voiceConfig.voice, "Orus");
  assert.deepEqual(body.generationConfig.responseModalities, ["AUDIO"]);
});

test("audioToWav passes WAV through and wraps raw PCM", () => {
  const wav = Buffer.concat([
    Buffer.from("RIFF"),
    Buffer.alloc(4),
    Buffer.from("WAVE"),
    Buffer.alloc(32),
  ]);
  assert.equal(audioToWav(wav, "audio/wav"), wav);
  const wrapped = audioToWav(Buffer.alloc(4800), "audio/L16;rate=24000");
  assert.equal(wrapped.toString("ascii", 0, 4), "RIFF");
  assert.equal(wrapped.length, 44 + 4800);
  assert.equal(wrapped.readUInt32LE(24), 24000);
});

test("default model is Gemini 3.8 Flash TTS", () => {
  assert.equal(DEFAULT_CONFIG.model, "gemini-3.8-flash-tts");
});

test("site config resolves zh-tw, zh-cn, and en with per-lang brand", () => {
  const site = loadConfig();
  const tw = resolveLangConfig(site, "zh-tw");
  const cn = resolveLangConfig(site, "zh-cn");
  const en = resolveLangConfig(site, "en");
  for (const resolved of [tw, cn, en]) {
    assert.equal(resolved.voice, "Orus");
    assert.match(resolved.style, /steady, unhurried pace/);
  }
  assert.match(tw.style, /Taipei accent/);
  assert.match(cn.style, /mainland accent/);
  assert.equal(tw.brand.mark, undefined);
  assert.equal(cn.brand.mark, undefined);
  assert.equal(en.brand.mark, undefined);
  assert.equal(tw.brand.suffix, "影片版");
  assert.equal(cn.brand.suffix, "视频版");
  assert.equal(en.brand.suffix, "Video");
});

test("compositionHtml uses the SC font face for zh-cn only", () => {
  const { scenes, styles } = parseScenes(html);
  validateVideo(scenes, { hook: "Hi.", deep: "Deep." });
  const timed = scenes.map((scene) => ({
    ...scene,
    duration: 5,
    audioDuration: 4.5,
    audioSrc: `assets/${scene.id}.wav`,
  }));
  const cn = compositionHtml(timed, resolveLangConfig(loadConfig(), "zh-cn"), "", styles);
  assert.match(cn, /<html lang="zh-cn">/);
  assert.match(cn, /Noto Sans CJK SC/);
  const tw = compositionHtml(timed, resolveLangConfig(loadConfig(), "zh-tw"), "", styles);
  assert.doesNotMatch(tw, /Noto Sans CJK SC/);
});

test("compositionHtml drops Noto Sans Mono (HyperFrames StaticGuard)", () => {
  const { scenes, styles } = parseScenes(html);
  validateVideo(scenes, { hook: "Hi.", deep: "Deep." });
  const timed = scenes.map((scene) => ({
    ...scene,
    duration: 5,
    audioDuration: 4.5,
    audioSrc: `assets/${scene.id}.wav`,
  }));
  const composition = compositionHtml(
    timed,
    { lang: "en", brand: null },
    'pre { font-family: ui-monospace, "Noto Sans Mono", monospace; }',
    styles,
  );
  assert.doesNotMatch(composition, /Noto Sans Mono/);
  assert.match(composition, /ui-monospace, monospace/);
});

test("compositionHtml renders brand without mark cleanly", () => {
  const { scenes, styles } = parseScenes(html);
  validateVideo(scenes, { hook: "Hi.", deep: "Deep." });
  const timed = scenes.map((scene) => ({
    ...scene,
    duration: 5,
    audioDuration: 4.5,
    audioSrc: `assets/${scene.id}.wav`,
  }));
  const composition = compositionHtml(
    timed,
    { lang: "en", brand: { name: "WebDong", suffix: "Video" } },
    "",
    styles,
  );
  assert.match(composition, /<span>WebDong · Video<\/span>/);
  assert.doesNotMatch(composition, /<b><\/b>/);
});

test("applyReveals turns data-at into absolute-delay CSS animation", () => {
  const out = applyReveals(
    '<div class="layer" data-at="0.5">PR2</div>' +
      '<div style="width:50%" data-at="0.25" data-reveal="highlight">PR1</div>' +
      "<p>static</p>",
    20,
    10,
  );
  // scene starts at 20s, duration 10s: 0.5 -> 25s, 0.25 -> 22.5s
  assert.match(out, /animation:vd-reveal \.45s ease-out both;animation-delay:25\.000s/);
  assert.match(out, /style="width:50%;animation:vd-highlight \.6s ease-out both;animation-delay:22\.500s"/);
  assert.match(out, /<p>static<\/p>/);
});

test("applyReveals rejects out-of-range data-at and unknown data-reveal", () => {
  assert.throws(() => applyReveals('<div data-at="1.5">x</div>', 0, 10), /data-at must be/);
  assert.throws(() => applyReveals('<div data-at="soon">x</div>', 0, 10), /data-at must be/);
  assert.throws(
    () => applyReveals('<div data-at="0.5" data-reveal="spin">x</div>', 0, 10),
    /data-reveal must be/,
  );
});

test("compositionHtml applies reveals with scene-relative timing", () => {
  const { scenes, styles } = parseScenes(
    '<section data-scene="a" data-chapter="A"><div data-at="0.5">x</div></section>' +
      '<section data-scene="b" data-chapter="B"><div data-at="0">y</div></section>',
  );
  validateVideo(scenes, { a: "A.", b: "B." });
  const timed = scenes.map((scene) => ({
    ...scene,
    duration: 10,
    audioDuration: 9.5,
    audioSrc: `assets/${scene.id}.wav`,
  }));
  const composition = compositionHtml(timed, { lang: "zh-tw", brand: null }, "", styles);
  assert.match(composition, /animation-delay:5\.000s/); // scene a: 0 + 0.5*10
  assert.match(composition, /animation-delay:10\.000s/); // scene b: 10 + 0*10
});

test("onscreenTextLength counts visible chars, ignoring style/tags/space", () => {
  assert.equal(onscreenTextLength("<style>.x{}</style><h2>拆 小</h2><div>PR1</div>"), 5);
  assert.equal(onscreenTextLength("<p>a &amp; b</p>"), 3);
});
