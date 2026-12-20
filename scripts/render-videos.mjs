#!/usr/bin/env node
/**
 * Render an explainer video from an HTML scene folder. Purely generic:
 * this file knows how to screenshot <section> scenes, synthesize narration,
 * and assemble video — never articles, never visual types. A video is
 * `video-scripts/<lang>/<slug>/` containing:
 *
 *   scenes.html     one <section data-scene="id" data-chapter="..."> per
 *                   scene; free-form HTML/CSS/SVG body, previewable in a
 *                   browser via the shared theme
 *   narration.json  { "<scene id>": "narration text", ... }
 *
 * Shared look lives in `video-scripts/theme.css` (helper classes authors
 * may use, never must); site settings (brand, voice, model, style, public
 * base URL) in `video-scripts/config.json`. Adding a video = adding one
 * folder. See docs/video-pipeline.md.
 *
 * Chrome contract: the renderer owns the top bar (brand + chapter), the
 * bottom progress bar, and burned captions (from narration.json). Authors
 * write only the scene body inside each <section>; a per-scene <style>
 * inside the section, or a top-level <style> in scenes.html applying to
 * every scene, is passed through.
 *
 * Usage:
 *   node scripts/render-videos.mjs <slug> [--lang zh-tw] [--dry-run]
 *     [--force] [--out-dir dir]
 *
 * Render-once semantics: output keys embed a hash of scenes.html +
 * narration.json + config.json + theme.css + TEMPLATE_VERSION. If the MP4
 * already exists at the public base URL, rendering is skipped (unless
 * --force). Scene WAVs are cached under `.video-cache/<slug>/` keyed by
 * model+voice+style+narration, so re-runs do not re-burn TTS quota
 * (free tier: 3 requests/min, 10 requests/day/model).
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
// v3: HTML scene folders replace the JSON scene schema.
export const TEMPLATE_VERSION = "3";

// Neutral defaults; video-scripts/config.json overrides per site.
export const DEFAULT_CONFIG = {
  lang: "zh-tw",
  brand: null,
  voice: "Orus",
  model: "gemini-3.1-flash-tts-preview",
  fallbackModel: "gemini-2.5-flash-preview-tts",
  style: "Speak naturally and conversationally, like explaining to a friend.",
  publicBaseUrl: "",
};

const ROOT = path.resolve(import.meta.dirname, "..");

// ---------------------------------------------------------------------------
// Pure helpers (unit-tested in scripts/render-videos.test.mjs)
// ---------------------------------------------------------------------------

/** Content hash naming a render: first 16 hex chars of sha256. */
export function computeHash({ scenesHtml, narration, config = DEFAULT_CONFIG, themeCss = "" }) {
  return createHash("sha256")
    .update(
      [
        scenesHtml,
        JSON.stringify(narration),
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

/** R2 object keys for a render. */
export function objectKeys(slug, hash) {
  return {
    mp4: `videos/${slug}/${hash}.mp4`,
    poster: `videos/${slug}/${hash}.jpg`,
    vtt: `videos/${slug}/${hash}.vtt`,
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

/** Split narration into caption sentences on 。！？ (terminator kept). */
export function splitSentences(text) {
  return text
    .split(/(?<=[。！？])/)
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

/** ASS timestamp: H:MM:SS.cc */
function assTimestamp(seconds) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  return `${hours}:${String(minutes).padStart(2, "0")}:${secs.toFixed(2).padStart(5, "0")}`;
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
 * Full HTML document for one scene frame (1920x1080): renderer chrome
 * (top bar + progress) around the authored scene body.
 */
export function frameHtml(
  index,
  scene,
  sceneCount,
  config = DEFAULT_CONFIG,
  themeCss = "",
  styles = "",
) {
  const pct = Math.trunc(((index + 1) / sceneCount) * 100);
  const brand = config.brand
    ? `<span><b>${esc(config.brand.mark ?? "")}</b> ${esc(config.brand.name ?? "")}` +
      `${config.brand.suffix ? ` · ${esc(config.brand.suffix)}` : ""}</span>`
    : "<span></span>";
  const top =
    `<div class=top>${brand}` + `<span>${pad2(index + 1)} / ${esc(scene.chapter)}</span></div>`;
  return (
    `<!doctype html><html><head><meta charset=utf-8><style>${themeCss}</style>${styles}</head>` +
    `<body class=frame>${top}${scene.html}<div class=progress style='width:${pct}%'></div></body></html>`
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
    throw new Error(`${command} ${args[0] ?? ""} exited ${result.status}: ${stderr}`);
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
 * One Gemini TTS request. Request shape mirrors the custom.gemini helper:
 * style instruction + "read exactly as written" directive, AUDIO modality,
 * prebuilt voice. Returns a WAV Buffer (PCM 16-bit mono, rate from mimeType).
 */
async function synthesize(narration, model, apiKey, config) {
  const prompt = `${config.style}\n\nRead the following text aloud exactly as written:\n${narration}`;
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          responseModalities: ["AUDIO"],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: config.voice } },
          },
        },
      }),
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
  const rateMatch = /rate=(\d+)/.exec(mime.replaceAll(";", " "));
  const sampleRate = rateMatch ? Number.parseInt(rateMatch[1], 10) : 24_000;
  return wavBuffer(Buffer.from(inline.data, "base64"), sampleRate);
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
 * paced >=21s apart, a per-minute 429 gets one 65s wait + retry per scene,
 * and a daily-quota / model-unavailable error switches the remaining scenes
 * to config.fallbackModel once. No other retry loops.
 */
async function synthesizeScenes(scenes, slug, apiKey, config) {
  const cacheDir = path.join(ROOT, ".video-cache", slug);
  mkdirSync(cacheDir, { recursive: true });
  const cacheFile = (scene, model) => {
    const key = createHash("sha256")
      .update([model, config.voice, config.style, scene.narration].join("\0"))
      .digest("hex")
      .slice(0, 16);
    return path.join(cacheDir, `${scene.id}-${key}.wav`);
  };

  let currentModel = config.model;
  let lastRequestStart = 0;
  const wavs = [];

  for (const scene of scenes) {
    // A previous run may have cached this scene under either model.
    const candidates = [...new Set([currentModel, config.model, config.fallbackModel])];
    const cached = candidates
      .map((model) => cacheFile(scene, model))
      .find((file) => existsSync(file) && statSync(file).size > 10_000);
    if (cached) {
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
        const wav = await synthesize(scene.narration, currentModel, apiKey, config);
        const file = cacheFile(scene, currentModel);
        writeFileSync(file, wav);
        console.log(`tts ${scene.id} (${currentModel}, ${(wav.length / 1e6).toFixed(2)} MB)`);
        wavs.push(file);
        break;
      } catch (error) {
        if (isDailyQuota(error) || isModelUnavailable(error)) {
          if (currentModel !== config.fallbackModel) {
            console.log(
              `tts ${scene.id}: ${currentModel} unavailable/daily quota hit, ` +
                `switching remaining scenes to ${config.fallbackModel}`,
            );
            currentModel = config.fallbackModel;
            lastRequestStart = 0; // quota is per model
            continue;
          }
          throw new Error(
            `TTS failed for scene ${scene.id}: daily quota exhausted on both ` +
              `${config.model} and ${config.fallbackModel} (10 req/day/model free tier). ` +
              `Cached scenes are kept in .video-cache/${slug}/; re-run tomorrow. ` +
              `Last error: ${error.message}`,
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

async function screenshotScenes(scenes, workDir, config, themeCss, styles) {
  // @playwright/test re-exports the Playwright browser launchers.
  const { chromium } = await import("@playwright/test");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 1,
    });
    const frames = [];
    for (const [index, scene] of scenes.entries()) {
      await page.setContent(frameHtml(index, scene, scenes.length, config, themeCss, styles), {
        waitUntil: "load",
      });
      // No schema means no fit guarantee: fail loudly on frame overflow
      // instead of silently cropping the scene in the video.
      const overflow = await page.evaluate(() => {
        const bad = [];
        for (const el of document.body.querySelectorAll("*")) {
          if (el.classList.contains("progress")) continue;
          const rect = el.getBoundingClientRect();
          if (rect.bottom > 1081 || rect.right > 1921 || rect.top < -1 || rect.left < -1) {
            bad.push(
              `${el.tagName.toLowerCase()}${el.className ? `.${String(el.className).split(" ").join(".")}` : ""}` +
                ` (${Math.round(rect.left)},${Math.round(rect.top)})-(${Math.round(rect.right)},${Math.round(rect.bottom)})`,
            );
          }
        }
        return bad.slice(0, 5);
      });
      if (overflow.length) {
        throw new Error(
          `scene "${scene.id}" overflows the 1920x1080 frame: ${overflow.join("; ")}`,
        );
      }
      const frame = path.join(workDir, `${index}.png`);
      await page.screenshot({ path: frame });
      frames.push(frame);
    }
    return frames;
  } finally {
    await browser.close();
  }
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
  const config = loadConfig();
  const lang = langArg ?? config.lang;
  const outDir = outDirArg ? path.resolve(process.cwd(), outDirArg) : path.join(ROOT, "dist-video");

  const script = loadVideo(ROOT, lang, slug);

  const hash = computeHash({ ...script, config });
  const keys = objectKeys(slug, hash);
  const publicBase = (process.env.VIDEO_PUBLIC_BASE_URL || config.publicBaseUrl).replace(
    /\/+$/,
    "",
  );
  const urls = {
    mp4: `${publicBase}/${keys.mp4}`,
    poster: `${publicBase}/${keys.poster}`,
    vtt: `${publicBase}/${keys.vtt}`,
  };

  console.log(`slug: ${slug}`);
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
    const frames = await screenshotScenes(
      script.scenes,
      workDir,
      config,
      script.themeCss,
      script.styles,
    );
    console.log(`frames: ${frames.length} screenshots (1920x1080)`);

    const wavs = await synthesizeScenes(script.scenes, slug, apiKey, config);
    console.log("tts done");

    const segments = [];
    const captions = [];
    let cursor = 0;
    for (const [index, scene] of script.scenes.entries()) {
      const duration = probeDuration(wavs[index]) + 0.45;
      const segment = path.join(workDir, `seg${index}.mp4`);
      segments.push(segment);
      run("ffmpeg", [
        "-y",
        "-v",
        "error",
        "-loop",
        "1",
        "-framerate",
        "12",
        "-i",
        frames[index],
        "-i",
        wavs[index],
        "-vf",
        `format=yuv420p,fade=t=in:st=0:d=0.25,fade=t=out:st=${(duration - 0.25).toFixed(2)}:d=0.25`,
        "-af",
        "apad",
        "-t",
        duration.toFixed(2),
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-tune",
        "stillimage",
        "-crf",
        "23",
        "-r",
        "12",
        "-c:a",
        "aac",
        "-b:a",
        "96k",
        segment,
      ]);
      const sentences = splitSentences(scene.narration);
      const totalChars = sentences.reduce((sum, s) => sum + [...s].length, 0);
      let acc = cursor;
      for (const sentence of sentences) {
        const sentenceDuration = (duration * [...sentence].length) / totalChars;
        captions.push({ start: acc, end: acc + sentenceDuration, text: sentence });
        acc += sentenceDuration;
      }
      cursor += duration;
      console.log(`${index} ${scene.id} ${duration.toFixed(1)}s`);
    }

    const concatList = path.join(workDir, "concat.txt");
    writeFileSync(concatList, segments.map((segment) => `file '${segment}'\n`).join(""));

    const ass =
      "[Script Info]\nScriptType: v4.00+\nPlayResX: 1920\nPlayResY: 1080\n\n" +
      "[V4+ Styles]\n" +
      "Format: Name, Fontname, Fontsize, PrimaryColour, BackColour, Bold, BorderStyle, Outline, Shadow, Alignment, MarginV\n" +
      "Style: Cap,Noto Sans CJK TC,46,&H00FFFFFF,&HAA000000,0,3,6,0,2,56\n\n" +
      "[Events]\nFormat: Layer, Start, End, Style, Text\n" +
      captions
        .map(
          (caption) =>
            `Dialogue: 0,${assTimestamp(caption.start)},${assTimestamp(caption.end)},Cap,` +
            `${caption.text.replaceAll(/[\r\n]+/g, " ")}\n`,
        )
        .join("");
    writeFileSync(path.join(workDir, "caps.ass"), ass);

    mkdirSync(outDir, { recursive: true });
    const files = {
      mp4: path.join(outDir, `${hash}.mp4`),
      poster: path.join(outDir, `${hash}.jpg`),
      vtt: path.join(outDir, `${hash}.vtt`),
    };

    // cwd=workDir so the ass filter takes a plain filename (no escaping).
    run(
      "ffmpeg",
      [
        "-y",
        "-v",
        "error",
        "-f",
        "concat",
        "-safe",
        "0",
        "-i",
        concatList,
        "-vf",
        "ass=caps.ass",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "23",
        "-c:a",
        "copy",
        "-movflags",
        "+faststart",
        files.mp4,
      ],
      { cwd: workDir },
    );

    run("ffmpeg", [
      "-y",
      "-v",
      "error",
      "-i",
      frames[0],
      "-frames:v",
      "1",
      "-q:v",
      "3",
      files.poster,
    ]);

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
