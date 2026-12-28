#!/usr/bin/env node
/**
 * Render an explainer video from an HTML scene folder. Purely generic:
 * this file synthesizes narration, generates a HyperFrames composition
 * (timed scene clips + caption clips + audio clips) from the scenes, and
 * lets HyperFrames (heygen-com/hyperframes) capture/encode the MP4 —
 * never articles, never visual types. A video is
 * `video-scripts/<lang>/<slug>/` containing:
 *
 *   scenes.html     one <section data-scene="id" data-chapter="..."> per
 *                   scene; free-form HTML/CSS/SVG body, previewable in a
 *                   browser via the shared theme
 *   narration.json  { "<scene id>": "narration text", ... }
 *
 * Shared look lives in `video-scripts/theme.css` (helper classes authors
 * may use, never must); site settings in `video-scripts/config.json`:
 * brand + model + public base URL are global (brand may be overridden
 * per language), voice/style are per language (`languages.<lang>`;
 * an undefined language is a hard error).
 * Adding a video = adding one folder. See docs/video-pipeline.md.
 *
 * Chrome contract: the generated composition owns the top bar (brand +
 * chapter), the bottom progress bar, and burned captions (timed clips
 * from narration.json). Authors
 * write only the scene body inside each <section>; a per-scene <style>
 * inside the section, or a top-level <style> in scenes.html applying to
 * every scene, is passed through.
 *
 * Usage:
 *   node scripts/render-videos.mjs <slug> [--lang zh-tw] [--dry-run]
 *     [--force] [--out-dir dir]
 *
 * Render-once semantics: output keys are
 * `videos/<slug>/<lang>/<hash>.{mp4,jpg,vtt}`, the hash covering
 * scenes.html + narration.json + lang + resolved per-lang config +
 * theme.css + TEMPLATE_VERSION. If the MP4 already exists at the public
 * base URL, rendering is skipped (unless --force). Scene WAVs are cached
 * under `.video-cache/<lang>/<slug>/` keyed by
 * lang+model+voice+style+narration, so re-runs do not re-burn TTS quota
 * (free tier: 3 requests/min, 10 requests/day/model). All scenes in one
 * render come from the single configured model — quota exhaustion fails
 * the run rather than mixing models (audibly different voices) mid-video,
 * and each scene is loudness-normalized before assembly.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

// Bump to re-render every video (changes the content hash / object keys).
// v4: HyperFrames composition replaces Playwright screenshots + ffmpeg assembly.
// v5: per-lang keys/config, single-model TTS, per-scene loudness normalization.
// v6: Gemini 3.8 Flash TTS (speechMetadata.style, WAV unary output).
export const TEMPLATE_VERSION = "6";

// Pinned HyperFrames CLI (also a devDependency; keep both in sync).
export const HYPERFRAMES_VERSION = "0.10.56";

// Neutral defaults; video-scripts/config.json overrides per site.
const DEFAULT_STYLE = "Speak naturally and conversationally, like explaining to a friend.";
export const DEFAULT_CONFIG = {
  defaultLang: "zh-tw",
  brand: null,
  model: "gemini-3.8-flash-tts",
  languages: {
    "zh-tw": { voice: "Orus", style: DEFAULT_STYLE },
    "zh-cn": {
      voice: "Orus",
      style:
        "Speak in natural everyday Mandarin Chinese, conversational and warm, " +
        "like explaining to a friend.",
    },
    en: { voice: "Orus", style: DEFAULT_STYLE },
  },
  publicBaseUrl: "",
};

/**
 * Resolve the effective config for one language: global model, brand
 * (per-language `brand` overrides the global one), and that language's
 * voice/style. An undefined language is a hard error —
 * silently reusing another language's voice/style would produce a video
 * in the wrong accent. Returns { lang, brand, model, voice, style }.
 */
export function resolveLangConfig(config, lang) {
  const entry = config.languages?.[lang];
  if (!entry?.voice || !entry?.style) {
    const defined = Object.keys(config.languages ?? {}).join(", ") || "(none)";
    throw new Error(
      `language "${lang}" is not defined in video-scripts/config.json ` +
        `(defined: ${defined}); add languages.${lang} with voice and style first`,
    );
  }
  return {
    lang,
    brand: entry.brand ?? config.brand ?? null,
    model: config.model,
    voice: entry.voice,
    style: entry.style,
  };
}

const ROOT = path.resolve(import.meta.dirname, "..");

// ---------------------------------------------------------------------------
// Pure helpers (unit-tested in scripts/render-videos.test.mjs)
// ---------------------------------------------------------------------------

/** Content hash naming a render: first 16 hex chars of sha256. */
export function computeHash({ scenesHtml, narration, lang, config, themeCss = "" }) {
  return createHash("sha256")
    .update(
      [
        scenesHtml,
        JSON.stringify(narration),
        lang,
        JSON.stringify(config),
        themeCss,
        TEMPLATE_VERSION,
      ].join("\0"),
    )
    .digest("hex")
    .slice(0, 16);
}

/** Load video-scripts/config.json over DEFAULT_CONFIG (missing file = defaults). */
export function loadConfig(root = ROOT) {
  const configPath = path.join(root, "video-scripts", "config.json");
  if (!existsSync(configPath)) return { ...DEFAULT_CONFIG };
  return { ...DEFAULT_CONFIG, ...JSON.parse(readFileSync(configPath, "utf8")) };
}

/** R2 object keys for a render: videos/<slug>/<lang>/<hash>.{mp4,jpg,vtt}. */
export function objectKeys(slug, lang, hash) {
  return {
    mp4: `videos/${slug}/${lang}/${hash}.mp4`,
    poster: `videos/${slug}/${lang}/${hash}.jpg`,
    vtt: `videos/${slug}/${lang}/${hash}.vtt`,
  };
}

/**
 * Post frontmatter snippet. `duration` (seconds) is omitted when unknown,
 * e.g. when the video already exists and rendering was skipped.
 */
export function frontmatterSnippet({ src, poster, duration }) {
  const lines = ["video:", `  src: ${src}`, `  poster: ${poster}`];
  if (Number.isFinite(duration)) {
    lines.push(`  duration: ${Math.round(duration)}`);
  }
  return lines.join("\n");
}

/** Split narration into caption sentences on 。！？ or .!?+space (terminator kept). */
export function splitSentences(text) {
  return text
    .split(/(?<=[。！？])|(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

/** WebVTT timestamp: HH:MM:SS.mmm */
export function vttTimestamp(seconds) {
  const totalMs = Math.round(seconds * 1000);
  const hours = Math.floor(totalMs / 3_600_000);
  const minutes = Math.floor((totalMs % 3_600_000) / 60_000);
  const secs = Math.floor((totalMs % 60_000) / 1000);
  const ms = totalMs % 1000;
  const pad = (value, width) => String(value).padStart(width, "0");
  return `${pad(hours, 2)}:${pad(minutes, 2)}:${pad(secs, 2)}.${pad(ms, 3)}`;
}

export function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#x27;");
}

const esc = escapeHtml;
const pad2 = (n) => String(n).padStart(2, "0");

// ---------------------------------------------------------------------------
// Scene folders: scenes.html + narration.json
// ---------------------------------------------------------------------------

function decodeAttr(value) {
  return value
    .replaceAll("&quot;", '"')
    .replaceAll("&#x27;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");
}

function parseAttrs(tag) {
  const attrs = {};
  for (const match of tag.matchAll(/([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    attrs[match[1]] = decodeAttr(match[2] ?? match[3]);
  }
  return attrs;
}

/**
 * Parse scenes.html into scenes. A scene is a top-level
 * <section data-scene="id" data-chapter="...">...</section>; nested
 * <section> elements inside a scene are part of its body. Top-level
 * <style> blocks (outside any scene) apply to every scene.
 * Returns { scenes: [{id, chapter, html}], styles: string }.
 */
export function parseScenes(scenesHtml) {
  const scenes = [];
  const styles = [];
  const tagPattern = /<section\b[^>]*>|<\/section\s*>|<style\b[^>]*>[\s\S]*?<\/style\s*>/gi;
  let current = null; // {id, chapter, depth, bodyStart}
  for (const match of scenesHtml.matchAll(tagPattern)) {
    const tag = match[0];
    if (/^<style/i.test(tag)) {
      if (!current) styles.push(tag);
      continue;
    }
    if (/^<\/section/i.test(tag)) {
      if (!current) continue;
      current.depth -= 1;
      if (current.depth === 0) {
        scenes.push({
          id: current.id,
          chapter: current.chapter,
          html: scenesHtml.slice(current.bodyStart, match.index),
        });
        current = null;
      }
      continue;
    }
    // Opening <section ...>
    if (current) {
      current.depth += 1;
      continue;
    }
    const attrs = parseAttrs(tag);
    if (!attrs["data-scene"]) continue; // not a scene; ignore stray section
    current = {
      id: attrs["data-scene"],
      chapter: attrs["data-chapter"] ?? "",
      depth: 1,
      bodyStart: match.index + tag.length,
    };
  }
  if (current) {
    throw new Error(`scene "${current.id}": <section> is never closed`);
  }
  return { scenes, styles: styles.join("\n") };
}

/**
 * Validate parsed scenes against narration.json ({sceneId: text}).
 * Every scene needs narration, ids unique, no orphan narration entries.
 * Returns scenes with narration attached.
 */
export function validateVideo(scenes, narration) {
  if (!scenes.length) {
    throw new Error(
      'no scenes found: scenes.html needs <section data-scene="id" data-chapter="..."> elements',
    );
  }
  if (!narration || typeof narration !== "object" || Array.isArray(narration)) {
    throw new Error('narration.json must be an object like { "scene-id": "narration text" }');
  }
  const seen = new Set();
  for (const scene of scenes) {
    if (seen.has(scene.id)) throw new Error(`duplicate scene id "${scene.id}" in scenes.html`);
    seen.add(scene.id);
    if (!scene.chapter) {
      throw new Error(`scene "${scene.id}" is missing data-chapter (shown in the top bar)`);
    }
    if (typeof narration[scene.id] !== "string" || !narration[scene.id].trim()) {
      throw new Error(`scene "${scene.id}" has no narration in narration.json`);
    }
    scene.narration = narration[scene.id];
  }
  for (const id of Object.keys(narration)) {
    if (!seen.has(id)) {
      throw new Error(`narration.json entry "${id}" has no matching <section data-scene="${id}">`);
    }
  }
  return scenes;
}

/** Load and validate video-scripts/<lang>/<slug>/ plus the shared theme. */
export function loadVideo(root, lang, slug) {
  const dir = path.join(root, "video-scripts", lang, slug);
  const scenesPath = path.join(dir, "scenes.html");
  const narrationPath = path.join(dir, "narration.json");
  const themePath = path.join(root, "video-scripts", "theme.css");
  for (const file of [scenesPath, narrationPath, themePath]) {
    if (!existsSync(file)) {
      throw new Error(`not found: ${path.relative(root, file)}`);
    }
  }
  const scenesHtml = readFileSync(scenesPath, "utf8");
  const narration = JSON.parse(readFileSync(narrationPath, "utf8"));
  const themeCss = readFileSync(themePath, "utf8");
  const { scenes, styles } = parseScenes(scenesHtml);
  validateVideo(scenes, narration);
  return { slug, lang, scenes, styles, scenesHtml, narration, themeCss };
}

/**
 * Caption cues for the whole video: narration split into sentences,
 * timed proportionally to sentence length within each scene (Gemini TTS
 * returns no word boundaries, so this is an estimate — same as before).
 * scenes: [{narration, duration}] where duration includes the tail pad.
 * Returns [{start, end, text, sceneId}].
 */
export function captionCues(scenes) {
  const cues = [];
  let cursor = 0;
  for (const scene of scenes) {
    const sentences = splitSentences(scene.narration);
    const totalChars = sentences.reduce((sum, x) => sum + [...x].length, 0);
    let acc = cursor;
    for (const sentence of sentences) {
      const duration = (scene.duration * [...sentence].length) / totalChars;
      cues.push({ start: acc, end: acc + duration, text: sentence, sceneId: scene.id });
      acc += duration;
    }
    cursor += scene.duration;
  }
  return cues;
}

/**
 * Reveal-sync: an element with data-at="0.4" appears when narration
 * reaches 40% of its scene; data-reveal="highlight" instead flashes an
 * accent outline/background and settles highlighted (element visible
 * throughout). The renderer rewrites these into a CSS animation whose
 * delay is absolute composition time (sceneStart + at * duration), so
 * HyperFrames' seekable CSS animation clock drives it — the same
 * character-proportional timing estimate captions use, not speech
 * alignment. Keyframes (vd-reveal / vd-highlight) live in theme.css so
 * the content hash covers them. Invalid data-at/data-reveal throws
 * here, which the placeholder layout-inspect pass runs before any TTS.
 */
export function applyReveals(html, sceneStart, sceneDuration) {
  return html.replace(
    /<([a-zA-Z][\w-]*)\b([^>]*\bdata-at\s*=\s*(?:"[^"]*"|'[^']*')[^>]*)>/g,
    (tag, name, attrText) => {
      const attrs = parseAttrs(attrText);
      const at = Number(attrs["data-at"]);
      if (!Number.isFinite(at) || at < 0 || at > 1) {
        throw new Error(`data-at must be a fraction 0..1, got "${attrs["data-at"]}"`);
      }
      const kind = attrs["data-reveal"] ?? "reveal";
      if (kind !== "reveal" && kind !== "highlight") {
        throw new Error(`data-reveal must be "reveal" or "highlight", got "${kind}"`);
      }
      const delay = (sceneStart + at * sceneDuration).toFixed(3);
      const anim =
        `animation:vd-${kind} ${kind === "highlight" ? ".6" : ".45"}s ease-out both;` +
        `animation-delay:${delay}s`;
      if (/\bstyle\s*=/.test(attrText)) {
        return tag.replace(
          /(\bstyle\s*=\s*")([^"]*)(")|(\bstyle\s*=\s*')([^']*)(')/,
          (m, dq, dv, dq2, sq, sv, sq2) =>
            dq ? `${dq}${dv};${anim}${dq2}` : `${sq}${sv};${anim}${sq2}`,
        );
      }
      return `<${name}${attrText} style="${anim}">`;
    },
  );
}

/**
 * On-screen text budget check: visible characters in a scene body
 * (style blocks and tags stripped, whitespace ignored). Scenes are
 * watched embedded at article-column / phone width, where the old
 * headline+cards+caption duplication was unreadable; authoring rule
 * is <= ~48 chars per scene (code scenes exempt by judgment). The
 * renderer only warns — existing scripts predate the rule.
 */
export function onscreenTextLength(html) {
  const text = html
    .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, "")
    .replace(/<[^>]+>/g, "")
    .replace(/&[a-z]+;|&#\d+;/gi, "x")
    .replace(/\s+/g, "");
  return [...text].length;
}

/**
 * Generate the HyperFrames composition (index.html) for a video.
 * scenes: [{id, chapter, html, narration, duration, audioDuration, audioSrc}]
 * where duration = audioDuration + tail pad, audioSrc is the asset path
 * inside the composition project. Scene clips, caption clips, and audio
 * clips are timed from the narration durations; HyperFrames captures and
 * encodes. Static scenes need no GSAP timeline (data-no-timeline), but
 * authors may add seekable CSS/WAAPI animation inside a scene.
 */
export function compositionHtml(scenes, config = DEFAULT_CONFIG, themeCss = "", styles = "") {
  const total = scenes.reduce((sum, scene) => sum + scene.duration, 0);
  const cues = captionCues(scenes);
  const clips = [];
  let cursor = 0;
  scenes.forEach((scene, index) => {
    const pct = Math.trunc(((index + 1) / scenes.length) * 100);
    const brand = config.brand
      ? `<span>${config.brand.mark ? `<b>${esc(config.brand.mark)}</b> ` : ""}` +
        `${esc(config.brand.name ?? "")}` +
        `${config.brand.suffix ? ` \u00b7 ${esc(config.brand.suffix)}` : ""}</span>`
      : "<span></span>";
    const top =
      `<div class=top>${brand}` + `<span>${pad2(index + 1)} / ${esc(scene.chapter)}</span></div>`;
    clips.push(
      `<div id="scene-${esc(scene.id)}" class="clip frame" data-start="${cursor.toFixed(3)}" ` +
        `data-duration="${scene.duration.toFixed(3)}" data-track-index="0">` +
        `${top}${applyReveals(scene.html, cursor, scene.duration)}` +
        `<div class=progress style="width:${pct}%"></div></div>`,
    );
    clips.push(
      `<audio id="audio-${esc(scene.id)}" class="clip" data-start="${cursor.toFixed(3)}" ` +
        `data-duration="${scene.audioDuration.toFixed(3)}" data-track-index="2" ` +
        `src="${esc(scene.audioSrc)}"></audio>`,
    );
    cursor += scene.duration;
  });
  cues.forEach((cue, index) => {
    clips.push(
      `<div id="cap-${index}" class="clip caption" data-start="${cue.start.toFixed(3)}" ` +
        `data-duration="${(cue.end - cue.start).toFixed(3)}" data-track-index="1">` +
        `<span>${esc(cue.text)}</span></div>`,
    );
  });
  // Strip CSS comments: theme.css prose mentions "<style>", which
  // HyperFrames' lint parser mistakes for an unbalanced style tag.
  // Drop "Noto Sans Mono" from font stacks: HyperFrames' StaticGuard
  // rejects font families it cannot auto-resolve without @font-face,
  // and CI has no such font installed, so it fell back to monospace
  // anyway. Removing it keeps the rendered typography identical.
  const css = themeCss
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/"Noto Sans Mono",\s*/g, "");
  // Simplified-Chinese glyphs need the SC face first; other languages
  // keep the TC stack (Latin text renders fine in it).
  const fontFamily =
    config.lang === "zh-cn"
      ? '"Noto Sans CJK SC","Noto Sans CJK TC",sans-serif'
      : '"Noto Sans CJK TC",sans-serif';
  return (
    `<!doctype html><html lang="${esc(config.lang ?? "zh-tw")}"><head><meta charset=utf-8>` +
    `<meta name="viewport" content="width=1920, height=1080"><style>${css}` +
    `html,body{margin:0;width:1920px;height:1080px;overflow:hidden;background:#f7f6f2}` +
    `#root{position:relative;width:1920px;height:1080px}` +
    `.frame{position:absolute;inset:0;width:1920px;height:1080px;background:#f7f6f2;` +
    `color:#0b0b0b;font-family:${fontFamily};overflow:hidden;padding:72px 96px}` +
    `.frame::before{content:"";position:absolute;inset:28px;` +
    `border:1px solid rgba(11,11,11,.14);pointer-events:none}` +
    `.caption{position:absolute;left:0;right:0;bottom:48px;text-align:center;z-index:5;` +
    `font-family:${fontFamily};font-size:40px;line-height:1.35}` +
    `.caption span{display:inline-block;max-width:1728px;background:rgba(0,0,0,.78);` +
    `color:#fff;padding:4px 16px}` +
    `</style>${styles}</head><body>` +
    `<div id="root" data-composition-id="main" data-start="0" ` +
    `data-duration="${total.toFixed(3)}" data-width="1920" data-height="1080" ` +
    `data-fps="12" data-no-timeline>${clips.join("\n")}</div></body></html>`
  );
}

// ---------------------------------------------------------------------------
// External tools: ffmpeg / ffprobe / Gemini TTS
// ---------------------------------------------------------------------------

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: "utf8", ...options });
  if (result.error) {
    throw new Error(`${command} failed to start: ${result.error.message}`);
  }
  if (result.status !== 0) {
    const stderr = (result.stderr ?? "").trim().slice(-1000);
    const stdout = (result.stdout ?? "").trim().slice(-2000);
    throw new Error(
      `${command} ${args[0] ?? ""} exited ${result.status}: ${stderr}\n${stdout}`,
    );
  }
  return result.stdout ?? "";
}

function probeDuration(file) {
  const stdout = run("ffprobe", [
    "-v",
    "error",
    "-show_entries",
    "format=duration",
    "-of",
    "csv=p=0",
    file,
  ]);
  const duration = Number.parseFloat(stdout.trim());
  if (!Number.isFinite(duration)) {
    throw new Error(`ffprobe returned no duration for ${file}`);
  }
  return duration;
}

/** Wrap raw PCM (16-bit mono) in a WAV container. */
function wavBuffer(pcm, sampleRate) {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16); // fmt chunk size
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28); // byte rate
  header.writeUInt16LE(2, 32); // block align
  header.writeUInt16LE(16, 34); // bits per sample
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

class TtsError extends Error {
  constructor(model, status, body) {
    super(`${model}: HTTP ${status} ${body.slice(0, 500)}`);
    this.status = status;
    this.body = body;
  }
}

/**
 * Gemini 3.8 TTS request body: `text` is a verbatim transcript (style
 * directions written into it may be spoken aloud), so the per-lang style
 * goes in `speechMetadata.style` and the voice in `voiceConfig.voice`
 * (prebuilt names like Orus still work). See Google's 3.8 migration guide.
 */
export function ttsRequestBody(narration, config) {
  return {
    contents: [{ parts: [{ text: narration, speechMetadata: { style: config.style } }] }],
    generationConfig: {
      responseModalities: ["AUDIO"],
      speechConfig: { voiceConfig: { voice: config.voice } },
    },
  };
}

/**
 * Normalize TTS audio bytes to a WAV Buffer. Gemini 3.8 unary requests
 * return a complete WAV file (RIFF header); earlier models returned raw
 * PCM. Pass WAV through untouched, wrap raw PCM (rate from mimeType).
 */
export function audioToWav(bytes, mime = "") {
  if (
    bytes.length >= 12 &&
    bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WAVE"
  ) {
    return bytes;
  }
  const rateMatch = /rate=(\d+)/.exec(mime.replaceAll(";", " "));
  const sampleRate = rateMatch ? Number.parseInt(rateMatch[1], 10) : 24_000;
  return wavBuffer(bytes, sampleRate);
}

/** One Gemini TTS request. Returns a WAV Buffer. */
async function synthesize(narration, model, apiKey, config) {
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify(ttsRequestBody(narration, config)),
      signal: AbortSignal.timeout(180_000),
    },
  );
  if (!response.ok) {
    throw new TtsError(model, response.status, await response.text());
  }
  const data = await response.json();
  const part = data?.candidates?.[0]?.content?.parts?.[0];
  const inline = part?.inlineData ?? part?.inline_data;
  if (!inline?.data) {
    throw new Error(`no audio in TTS response: ${JSON.stringify(data).slice(0, 500)}`);
  }
  const mime = inline.mimeType ?? inline.mime_type ?? "";
  return audioToWav(Buffer.from(inline.data, "base64"), mime);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function isDailyQuota(error) {
  return (
    error instanceof TtsError &&
    error.status === 429 &&
    /per day|perday|daily|requestsperday/i.test(error.body)
  );
}

function isModelUnavailable(error) {
  return (
    error instanceof TtsError &&
    (error.status === 404 ||
      /not found|not supported|unavailable|does not exist|is not found/i.test(error.body))
  );
}

/**
 * Synthesize every scene sequentially, using the on-disk WAV cache.
 * Free-tier quota is 3 req/min and 10 req/day/model: uncached requests are
 * paced >=21s apart and a per-minute 429 gets one 65s wait + retry per
 * scene. There is deliberately NO fallback model: every scene in one
 * video must come from config.model, because mixing models mid-video is
 * audibly a different voice. Daily-quota / model-unavailable fails the
 * run (cached scenes are kept, so a re-run tomorrow only requests the
 * missing scenes). config is the resolved per-lang config.
 */
async function synthesizeScenes(scenes, slug, apiKey, config) {
  const cacheDir = path.join(ROOT, ".video-cache", config.lang, slug);
  mkdirSync(cacheDir, { recursive: true });
  const cacheFile = (scene) => {
    const key = createHash("sha256")
      .update([config.lang, config.model, config.voice, config.style, scene.narration].join("\0"))
      .digest("hex")
      .slice(0, 16);
    return path.join(cacheDir, `${scene.id}-${key}.wav`);
  };

  let lastRequestStart = 0;
  const wavs = [];

  for (const scene of scenes) {
    const cached = cacheFile(scene);
    if (existsSync(cached) && statSync(cached).size > 10_000) {
      console.log(`tts cache ${scene.id}`);
      wavs.push(cached);
      continue;
    }

    let retriedPerMinute = false;
    for (;;) {
      const waitMs = lastRequestStart + 21_000 - Date.now();
      if (lastRequestStart && waitMs > 0) {
        console.log(`tts pacing: waiting ${Math.ceil(waitMs / 1000)}s (3 req/min quota)`);
        await sleep(waitMs);
      }
      lastRequestStart = Date.now();
      try {
        const wav = await synthesize(scene.narration, config.model, apiKey, config);
        writeFileSync(cached, wav);
        console.log(`tts ${scene.id} (${config.model}, ${(wav.length / 1e6).toFixed(2)} MB)`);
        wavs.push(cached);
        break;
      } catch (error) {
        if (error instanceof TtsError && error.status === 402) {
          throw new Error(
            `TTS failed for scene ${scene.id}: HTTP 402 — Gemini prepayment ` +
              `credits depleted on the API key's project. Top up in AI Studio ` +
              `(Billing) before rendering; cached scenes are kept. ` +
              `Last error: ${error.message}`,
          );
        }
        if (isDailyQuota(error) || isModelUnavailable(error)) {
          throw new Error(
            `TTS failed for scene ${scene.id}: ${config.model} daily quota exhausted ` +
              `or model unavailable (10 req/day/model free tier). Not switching models ` +
              `mid-video — that changes the voice. Cached scenes are kept in ` +
              `.video-cache/${config.lang}/${slug}/; re-run tomorrow or change ` +
              `config.model for the whole video. Last error: ${error.message}`,
          );
        }
        if (error instanceof TtsError && error.status === 429 && !retriedPerMinute) {
          retriedPerMinute = true;
          console.log(`tts rate-limited (per-minute), waiting 65s: ${scene.id}`);
          await sleep(65_000);
          lastRequestStart = 0;
          continue;
        }
        throw new Error(`TTS failed for scene ${scene.id}: ${error.message}`);
      }
    }
  }
  return wavs;
}

/**
 * ffmpeg args to loudness-normalize one scene WAV (EBU R128 loudnorm,
 * single-pass): per-scene TTS generations differ in level, and matching
 * loudness removes most of the audible scene-to-scene jump. Output is
 * resampled back to 24 kHz (loudnorm internally upsamples to 192 kHz).
 */
export function loudnormArgs(input, output) {
  return [
    "-y",
    "-v",
    "error",
    "-i",
    input,
    "-af",
    "loudnorm=I=-16:TP=-1.5:LRA=11",
    "-ar",
    "24000",
    output,
  ];
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const options = { slug: null, lang: null, dryRun: false, force: false, outDir: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--dry-run") options.dryRun = true;
    else if (arg === "--force") options.force = true;
    else if (arg === "--out-dir") {
      i += 1;
      if (!argv[i]) throw new Error("--out-dir requires a directory argument");
      options.outDir = argv[i];
    } else if (arg.startsWith("--out-dir=")) {
      options.outDir = arg.slice("--out-dir=".length);
    } else if (arg === "--lang") {
      i += 1;
      if (!argv[i]) throw new Error("--lang requires a language argument");
      options.lang = argv[i];
    } else if (arg.startsWith("--lang=")) {
      options.lang = arg.slice("--lang=".length);
    } else if (arg.startsWith("-")) {
      throw new Error(`unknown option: ${arg}`);
    } else if (options.slug === null) {
      options.slug = arg;
    } else {
      throw new Error(`unexpected argument: ${arg}`);
    }
  }
  if (!options.slug) {
    throw new Error(
      "usage: node scripts/render-videos.mjs <slug> [--lang zh-tw] [--dry-run] [--force] [--out-dir dir]",
    );
  }
  if (!/^[a-z0-9][a-z0-9-]*$/.test(options.slug)) {
    throw new Error(`invalid slug: ${options.slug}`);
  }
  return options;
}

async function headExists(url) {
  try {
    const response = await fetch(url, {
      method: "HEAD",
      signal: AbortSignal.timeout(15_000),
    });
    return { exists: response.status === 200, note: `HTTP ${response.status}` };
  } catch (error) {
    return { exists: false, note: `HEAD failed (${error.message}); treating as not exists` };
  }
}

async function main() {
  const startedAt = Date.now();
  const {
    slug,
    lang: langArg,
    dryRun,
    force,
    outDir: outDirArg,
  } = parseArgs(process.argv.slice(2));
  const siteConfig = loadConfig();
  const lang = langArg ?? siteConfig.defaultLang;
  const config = resolveLangConfig(siteConfig, lang); // hard error on undefined lang
  const outDir = outDirArg ? path.resolve(process.cwd(), outDirArg) : path.join(ROOT, "dist-video");

  const script = loadVideo(ROOT, lang, slug);
  for (const scene of script.scenes) {
    const chars = onscreenTextLength(scene.html);
    if (chars > 48) {
      console.log(
        `warn: scene "${scene.id}" has ${chars} on-screen chars (budget ~48; ` +
          `unreadable at article-column width — move detail into narration)`,
      );
    }
  }

  const hash = computeHash({ ...script, lang, config });
  const keys = objectKeys(slug, lang, hash);
  const publicBase = (process.env.VIDEO_PUBLIC_BASE_URL || siteConfig.publicBaseUrl).replace(
    /\/+$/,
    "",
  );
  const urls = {
    mp4: `${publicBase}/${keys.mp4}`,
    poster: `${publicBase}/${keys.poster}`,
    vtt: `${publicBase}/${keys.vtt}`,
  };

  console.log(`slug: ${slug} (lang: ${lang})`);
  console.log(
    `hash: ${hash} (template v${TEMPLATE_VERSION}, voice ${config.voice}, model ${config.model})`,
  );
  console.log(`scenes: ${script.scenes.length}`);
  console.log(`keys: ${keys.mp4} | ${keys.poster} | ${keys.vtt}`);
  console.log(`urls: ${urls.mp4} | ${urls.poster} | ${urls.vtt}`);
  console.log(`out-dir: ${outDir}`);

  const { exists, note } = await headExists(urls.mp4);
  console.log(`exists check: ${exists ? "exists" : "not exists"} (${note})`);

  const manifestPath = path.join(outDir, "render-result.json");
  const writeManifest = (manifest) => {
    mkdirSync(outDir, { recursive: true });
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    console.log(`manifest: ${manifestPath}`);
  };
  const baseManifest = {
    slug,
    lang,
    hash,
    templateVersion: TEMPLATE_VERSION,
    voice: config.voice,
    model: config.model,
    keys,
    urls,
  };

  if (dryRun) {
    console.log(
      exists && !force
        ? "decision: skip (already rendered; use --force to re-render)"
        : "decision: render",
    );
    console.log("dry-run: no TTS calls, no files written");
    return;
  }

  if (exists && !force) {
    const snippet = frontmatterSnippet({ src: urls.mp4, poster: urls.poster });
    console.log("already exists, skipping render (use --force to re-render)");
    console.log(snippet);
    console.log("# duration unknown when skipping; read it from the existing post/video");
    writeManifest({
      ...baseManifest,
      skipped: true,
      duration: null,
      frontmatter: snippet,
      files: null,
    });
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY env var is required for a real render (or use --dry-run)");
  }
  run("ffmpeg", ["-version"]);
  run("ffprobe", ["-version"]);

  const workDir = mkdtempSync(path.join(os.tmpdir(), `video-${slug}-`));
  try {
    // HyperFrames project: generated composition + narration assets.
    // Scene duration = audio + 0.45s tail pad (same pacing as before).
    const projectDir = path.join(workDir, "composition");
    const assetsDir = path.join(projectDir, "assets");
    mkdirSync(assetsDir, { recursive: true });
    writeFileSync(
      path.join(projectDir, "hyperframes.json"),
      JSON.stringify(
        {
          paths: {
            blocks: "compositions",
            components: "compositions/components",
            assets: "assets",
          },
          media: { autoProxy: true },
        },
        null,
        2,
      ),
    );

    // Prefer the pinned devDependency; fall back to npx with the same pin.
    const localCli = path.join(ROOT, "node_modules", ".bin", "hyperframes");
    const [cli, cliPrefix] = existsSync(localCli)
      ? [localCli, []]
      : ["npx", ["--yes", `hyperframes@${HYPERFRAMES_VERSION}`]];
    const hyperframes = (args) =>
      run(cli, [...cliPrefix, ...args], { maxBuffer: 64 * 1024 * 1024 });
    const hyperframesStream = (args) => {
      const result = spawnSync(cli, [...cliPrefix, ...args], { stdio: "inherit" });
      if (result.error) throw new Error(`hyperframes failed to start: ${result.error.message}`);
      if (result.status !== 0) throw new Error(`hyperframes ${args[0]} exited ${result.status}`);
    };

    // Layout inspect BEFORE TTS, on placeholder silent audio with
    // estimated durations: a scene that spills out of the 1920x1080
    // frame must fail without burning TTS quota. The composition is
    // rewritten with real durations after synthesis; layout is static
    // per scene, so the placeholder pass checks the same boxes.
    const placeholderScenes = script.scenes.map((scene) => {
      const audioSrc = `assets/${scene.id}.wav`;
      const estimated = Math.max(8, scene.narration.length / 12);
      run("ffmpeg", [
        "-y", "-v", "error", "-f", "lavfi",
        "-i", "anullsrc=r=24000:cl=mono",
        "-t", String(estimated),
        path.join(projectDir, audioSrc),
      ]);
      return { ...scene, audioDuration: estimated, duration: estimated + 0.45, audioSrc };
    });
    writeFileSync(
      path.join(projectDir, "index.html"),
      compositionHtml(placeholderScenes, config, script.themeCss, script.styles),
    );
    const inspect = hyperframes(["inspect", projectDir]);
    const layout = /(\d+) layout issues/.exec(inspect);
    if (!layout || Number(layout[1]) > 0) {
      throw new Error(`hyperframes inspect reported layout issues:\n${inspect.slice(-2000)}`);
    }
    console.log("hyperframes inspect: 0 layout issues");

    const wavs = await synthesizeScenes(script.scenes, slug, apiKey, config);
    console.log("tts done");

    const scenes = script.scenes.map((scene, index) => {
      const audioSrc = `assets/${scene.id}.wav`;
      // Loudness-normalize each scene so levels match across the video;
      // the cache keeps the raw TTS WAV, normalization is render-time.
      run("ffmpeg", loudnormArgs(wavs[index], path.join(projectDir, audioSrc)));
      const audioDuration = probeDuration(path.join(projectDir, audioSrc));
      console.log(`${index} ${scene.id} ${(audioDuration + 0.45).toFixed(1)}s`);
      return { ...scene, audioDuration, duration: audioDuration + 0.45, audioSrc };
    });
    writeFileSync(
      path.join(projectDir, "index.html"),
      compositionHtml(scenes, config, script.themeCss, script.styles),
    );

    mkdirSync(outDir, { recursive: true });
    const files = {
      mp4: path.join(outDir, `${hash}.mp4`),
      poster: path.join(outDir, `${hash}.jpg`),
      vtt: path.join(outDir, `${hash}.vtt`),
    };

    console.log(`hyperframes render (v${HYPERFRAMES_VERSION}, 12fps, crf 23)`);
    hyperframesStream([
      "render",
      projectDir,
      "-o",
      files.mp4,
      "--fps",
      "12",
      "--crf",
      "23",
      "--workers",
      "4",
    ]);

    // Poster: first second of the rendered MP4 (ffmpeg still used for
    // this and ffprobe durations; assembly/captions are HyperFrames').
    run("ffmpeg", [
      "-y",
      "-v",
      "error",
      "-ss",
      "1",
      "-i",
      files.mp4,
      "-frames:v",
      "1",
      "-q:v",
      "3",
      files.poster,
    ]);

    const captions = captionCues(scenes);
    const vtt =
      "WEBVTT\n\n" +
      captions
        .map(
          (caption) =>
            `${vttTimestamp(caption.start)} --> ${vttTimestamp(caption.end)}\n` +
            `${caption.text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")}\n`,
        )
        .join("\n");
    writeFileSync(files.vtt, vtt);

    const duration = probeDuration(files.mp4);
    const snippet = frontmatterSnippet({
      src: urls.mp4,
      poster: urls.poster,
      duration,
    });
    console.log(`DONE ${files.mp4}`);
    console.log(`duration: ${duration.toFixed(1)}s`);
    for (const [kind, file] of Object.entries(files)) {
      console.log(`size ${kind}: ${(statSync(file).size / 1e6).toFixed(2)} MB (${file})`);
    }
    console.log(snippet);
    writeManifest({
      ...baseManifest,
      skipped: false,
      duration: Math.round(duration),
      frontmatter: snippet,
      files,
    });
    console.log(`total: ${((Date.now() - startedAt) / 1000).toFixed(1)}s`);
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  main().catch((error) => {
    console.error(`error: ${error.message}`);
    process.exitCode = 1;
  });
}
