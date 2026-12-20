#!/usr/bin/env node
/**
 * Render an explainer video from a scene-script JSON. Purely generic:
 * this file knows scene *types*, never articles. All content — narration,
 * headlines, diagram boxes, code, tables — lives in
 * `video-scripts/<lang>/<slug>.json`; site-wide settings (brand, voice,
 * model, style, public base URL) live in `video-scripts/config.json`.
 * Adding a video = adding one JSON file. See docs/video-pipeline.md.
 *
 * Usage:
 *   node scripts/render-videos.mjs <slug> [--lang zh-tw] [--dry-run]
 *     [--force] [--out-dir dir]
 *
 * Screenshots each scene with Playwright Chromium (1920x1080), synthesizes
 * narration with Gemini TTS, and assembles MP4 + poster JPG + WebVTT with
 * ffmpeg.
 *
 * Render-once semantics: the output object keys embed a hash of
 * script + config + TEMPLATE_VERSION. If the MP4 already exists at the
 * public base URL, rendering is skipped (unless --force). Bump
 * TEMPLATE_VERSION to re-render everything after a visual/template change.
 *
 * Scene WAVs are cached under `.video-cache/<slug>/` keyed by a hash of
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
// v2: data-driven scene schema (visual content moved into script JSON).
export const TEMPLATE_VERSION = "2";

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
export function computeHash(script, config = DEFAULT_CONFIG) {
  return createHash("sha256")
    .update(JSON.stringify(script) + JSON.stringify(config) + TEMPLATE_VERSION)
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

// ---------------------------------------------------------------------------
// Scene visuals (ported from render_explainer.py)
// ---------------------------------------------------------------------------

const CSS = `
*{margin:0;padding:0;box-sizing:border-box}
body{width:1920px;height:1080px;background:#f7f6f2;color:#0b0b0b;font-family:'Noto Sans CJK TC',sans-serif;position:relative;overflow:hidden;padding:72px 96px}
body::before{content:'';position:absolute;inset:28px;border:1px solid rgba(11,11,11,.14);pointer-events:none}
.top{display:flex;justify-content:space-between;font-family:monospace;font-size:24px;letter-spacing:.08em;text-transform:uppercase;color:#6f6b63;border-bottom:1px solid rgba(11,11,11,.14);padding-bottom:28px}
.top b{color:#ff3b00}
h1{font-size:96px;line-height:1.3;margin-top:100px}
h2{font-size:72px;line-height:1.3;margin-top:56px}
.sub{font-size:34px;color:#6f6b63;margin-top:36px;line-height:1.6}
.progress{position:absolute;left:0;bottom:0;height:8px;background:#ff3b00}
.cards{display:flex;gap:36px;margin-top:64px}
.card{flex:1;border:2px solid #0b0b0b;padding:44px;min-height:420px;background:#fff}
.num{font-family:monospace;color:#ff3b00;font-size:30px}
.card h3{font-size:46px;margin:28px 0 24px;line-height:1.35;white-space:pre-line}
.card p{font-size:32px;line-height:1.6;color:#44403a}
pre{background:#111;color:#e8e6df;font-family:'Noto Sans Mono CJK TC',monospace;font-size:35px;line-height:1.62;padding:42px 52px;margin-top:44px;border-radius:6px;white-space:pre-wrap}
.k{color:#ff7a59}.s{color:#a8d8a8}.c{color:#8a8578}
.hl{background:rgba(255,59,0,.28);display:block;margin:0 -52px;padding:0 52px}
table{width:100%;border-collapse:collapse;margin-top:56px;font-size:38px}
th,td{border-bottom:1px solid rgba(11,11,11,.2);padding:28px 24px;text-align:left}
th{font-family:monospace;font-size:26px;letter-spacing:.08em;color:#6f6b63;text-transform:uppercase}
td.mono{font-family:'Noto Sans Mono CJK TC',monospace;font-size:33px}
.flow{display:flex;align-items:stretch;gap:18px;margin-top:96px}
.step{flex:1;border:2px solid #0b0b0b;background:#fff;padding:34px 26px;min-height:300px}
.step .num{font-size:26px}.step h3{font-size:37px;margin:20px 0 16px;line-height:1.4}.step p{font-size:28px;color:#44403a;line-height:1.55}
.arrow{align-self:center;font-size:44px;color:#ff3b00}
.diagram{display:flex;align-items:center;gap:34px;margin-top:80px}
.box{border:2px solid #0b0b0b;background:#fff;padding:44px;flex:1;min-height:360px}
.box.dark{background:#0b0b0b;color:#f7f6f2}
.box h3{font-size:48px;margin-bottom:24px}.box p{font-size:32px;line-height:1.65;color:#44403a}.box.dark p{color:#cfcabf}
.ends{display:flex;flex-direction:column;gap:20px;flex:1}
.end{border:2px solid #0b0b0b;background:#fff;padding:24px 36px;font-size:34px;font-family:monospace}
.btnrow{display:flex;gap:72px;margin-top:92px}
.device{text-align:center;font-family:monospace;font-size:26px;color:#6f6b63}
.btn{width:340px;padding:34px 0;font-size:38px;color:#fff;background:#2563eb;border-radius:10px;margin-bottom:24px;font-family:'Noto Sans CJK TC',sans-serif}
.btn.wrong{background:#7c3aed}
.chips{display:flex;flex-direction:column;gap:28px;margin-top:84px}
.chiprow{display:flex;align-items:center;gap:32px;font-family:'Noto Sans Mono CJK TC',monospace;font-size:40px}
.chip{border:2px solid #0b0b0b;background:#fff;padding:26px 40px;min-width:460px;text-align:center}
.chip.bad{border-color:#ff3b00;color:#ff3b00}
.vs{color:#6f6b63;font-size:30px}
.outs{display:grid;grid-template-columns:1fr 1fr;gap:30px;margin-top:50px}
.out{background:#111;color:#e8e6df;border-radius:6px;padding:30px 38px}
.out .fn{font-family:monospace;color:#ff7a59;font-size:26px;margin-bottom:16px}
.out pre{background:none;padding:0;margin:0;font-size:29px;line-height:1.55}
ul.big{margin-top:56px;list-style:none}
ul.big li{font-size:45px;line-height:1.5;padding:26px 0;border-bottom:1px solid rgba(11,11,11,.16)}
ul.big li b{color:#ff3b00;font-family:monospace;font-size:32px;margin-right:28px}
`;

const esc = escapeHtml;
const headlineHtml = (scene) => esc(scene.headline).replaceAll("\n", "<br>");
const multiline = (text) => esc(text).replaceAll("\n", "<br>");
const pad2 = (n) => String(n).padStart(2, "0");

/**
 * Generic code coloring: // comments, "strings" (a string followed by `:`
 * is a key), and caller-supplied keywords. Everything else stays plain.
 */
export function highlightCode(code, keywords = []) {
  const keywordSet = new Set(keywords);
  const pattern = /(\/\/[^\n]*)|("(?:[^"\\]|\\.)*")(\s*:)?|([A-Za-z_$][\w$]*)/g;
  let out = "";
  let last = 0;
  for (const match of code.matchAll(pattern)) {
    out += esc(code.slice(last, match.index));
    const [whole, comment, string, colon, word] = match;
    if (comment) out += `<span class=c>${esc(comment)}</span>`;
    else if (string) out += `<span class=${colon ? "k" : "s"}>${esc(string)}</span>${colon ?? ""}`;
    else if (keywordSet.has(word)) out += `<span class=k>${esc(word)}</span>`;
    else out += esc(word);
    last = match.index + whole.length;
  }
  return out + esc(code.slice(last));
}

function codeHtml(visual) {
  const { code, keywords, highlight } = visual;
  if (!highlight) return highlightCode(code, keywords);
  const at = code.indexOf(highlight);
  if (at === -1) throw new Error(`code highlight not found in code: ${highlight}`);
  return (
    highlightCode(code.slice(0, at), keywords) +
    `<span class=hl>${highlightCode(highlight, keywords)}</span>` +
    highlightCode(code.slice(at + highlight.length), keywords)
  );
}

// One renderer per visual type. Each takes (scene, visual) and returns the
// frame body HTML; all content comes from the script JSON. To support a
// genuinely new kind of scene, add one entry here + document it — existing
// scripts never change.
const VISUAL_RENDERERS = {
  // Big headline only; optional sub line.
  title: (scene, visual) =>
    `<h1>${headlineHtml(scene)}</h1>` +
    (visual.sub ? `<p class=sub>${multiline(visual.sub)}</p>` : ""),

  // Rows of left vs right chips; the right chip is flagged unless bad:"left".
  compare: (scene, visual) =>
    `<h1>${headlineHtml(scene)}</h1><div class=chips>` +
    visual.rows
      .map(
        (row) =>
          `<div class=chiprow><div class='chip${row.bad === "left" ? " bad" : ""}'>${esc(row.left)}</div>` +
          `<div class=vs>vs</div><div class='chip${row.bad === "left" ? "" : " bad"}'>${esc(row.right)}</div>` +
          (row.note ? `<div class=vs>${esc(row.note)}</div>` : "") +
          "</div>",
      )
      .join("") +
    "</div>",

  // A row of labeled buttons (e.g. same UI element across platforms);
  // per-item color/label override the shared label.
  buttons: (scene, visual) =>
    `<h1>${headlineHtml(scene)}</h1><div class=btnrow>` +
    visual.items
      .map(
        (item) =>
          `<div class=device><div class=btn${item.color ? ` style='background:${esc(item.color)}'` : ""}>` +
          `${esc(item.label ?? visual.label ?? "")}</div>${esc(item.name)}</div>`,
      )
      .join("") +
    "</div>",

  cards: (scene, visual) =>
    `<h2>${esc(scene.headline)}</h2><div class=cards>` +
    visual.items
      .map(
        (item, i) =>
          `<div class=card><div class=num>${esc(item.num ?? pad2(i + 1))}</div>` +
          `<h3>${esc(item.title)}</h3><p>${esc(item.text)}</p></div>`,
      )
      .join("") +
    "</div>",

  // boxes -> boxes -> ends column, arrows between stages.
  diagram: (scene, visual) => {
    const stages = visual.boxes.map(
      (box) =>
        `<div class='box${box.dark ? " dark" : ""}'>` +
        (box.label ? `<div class=num>${esc(box.label)}</div>` : "") +
        `<h3>${esc(box.title)}</h3><p>${multiline(box.text ?? "")}</p></div>`,
    );
    if (visual.ends?.length) {
      stages.push(
        `<div class=ends>${visual.ends.map((end) => `<div class=end>${esc(end)}</div>`).join("")}</div>`,
      );
    }
    return `<h2>${esc(scene.headline)}</h2><div class=diagram>${stages.join("<div class=arrow>→</div>")}</div>`;
  },

  code: (scene, visual) => `<h2>${esc(scene.headline)}</h2><pre>${codeHtml(visual)}</pre>`,

  // First column plain, the rest mono; optional headlineSuffix and sub.
  table: (scene, visual) => {
    let body =
      `<h2>${esc(scene.headline)}${esc(visual.headlineSuffix ?? "")}</h2><table><tr>` +
      visual.headers.map((head) => `<th>${esc(head)}</th>`).join("") +
      "</tr>" +
      visual.rows
        .map(
          (row) =>
            "<tr>" +
            row
              .map((cell, j) => (j ? `<td class=mono>${esc(cell)}</td>` : `<td>${esc(cell)}</td>`))
              .join("") +
            "</tr>",
        )
        .join("") +
      "</table>";
    if (visual.sub) body += `<p class=sub>${esc(visual.sub)}</p>`;
    return body;
  },

  flow: (scene, visual) =>
    `<h2>${esc(scene.headline)}</h2><div class=flow>` +
    visual.steps
      .map(
        (step, i) =>
          `<div class=step><div class=num>${esc(step.num ?? pad2(i + 1))}</div>` +
          `<h3>${esc(step.title)}</h3><p>${esc(step.text ?? "")}</p></div>`,
      )
      .join("<div class=arrow>→</div>") +
    "</div>",

  // Grid of named code/output panels.
  outputs: (scene, visual) =>
    `<h2>${esc(scene.headline)}</h2><div class=outs>` +
    visual.items
      .map(
        (item) =>
          `<div class=out><div class=fn>${esc(item.name)}</div><pre>${esc(item.code)}</pre></div>`,
      )
      .join("") +
    "</div>",

  // Numbered list with optional sub line (closing / takeaways).
  list: (scene, visual) =>
    `<h2>${esc(scene.headline)}</h2><ul class=big>` +
    visual.items.map((item, i) => `<li><b>${pad2(i + 1)}</b>${esc(item)}</li>`).join("") +
    "</ul>" +
    (visual.sub ? `<p class=sub>${esc(visual.sub)}</p>` : ""),
};

export const VISUAL_TYPES = Object.keys(VISUAL_RENDERERS);

// Required content fields per type, for validation errors that name the fix.
const REQUIRED_FIELDS = {
  title: [],
  compare: ["rows"],
  buttons: ["items"],
  cards: ["items"],
  diagram: ["boxes"],
  code: ["code"],
  table: ["headers", "rows"],
  flow: ["steps"],
  outputs: ["items"],
  list: ["items"],
};

/** Validate a parsed script; throws with the scene id and what's wrong. */
export function validateScript(script) {
  if (!Array.isArray(script.scenes) || script.scenes.length === 0) {
    throw new Error(`script ${script.slug ?? "?"} has no scenes`);
  }
  const seen = new Set();
  for (const scene of script.scenes) {
    for (const field of ["id", "chapter", "headline", "narration"]) {
      if (typeof scene[field] !== "string" || !scene[field]) {
        throw new Error(`scene ${scene.id ?? "?"} is missing string field "${field}"`);
      }
    }
    if (seen.has(scene.id)) throw new Error(`duplicate scene id "${scene.id}"`);
    seen.add(scene.id);
    const visual = scene.visual;
    if (!visual || typeof visual !== "object" || typeof visual.type !== "string") {
      throw new Error(
        `scene ${scene.id}: "visual" must be an object like {"type":"cards","items":[...]} ` +
          `(supported types: ${VISUAL_TYPES.join(", ")})`,
      );
    }
    if (!VISUAL_RENDERERS[visual.type]) {
      throw new Error(
        `scene ${scene.id}: unknown visual type "${visual.type}" ` +
          `(supported types: ${VISUAL_TYPES.join(", ")})`,
      );
    }
    for (const field of REQUIRED_FIELDS[visual.type]) {
      const value = visual[field];
      const ok =
        field === "code"
          ? typeof value === "string" && value
          : Array.isArray(value) && value.length;
      if (!ok) {
        throw new Error(`scene ${scene.id}: visual type "${visual.type}" requires "${field}"`);
      }
    }
  }
  return script;
}

/** Full HTML document for one scene frame (1920x1080). */
export function frameHtml(index, scene, sceneCount, config = DEFAULT_CONFIG) {
  const pct = Math.trunc(((index + 1) / sceneCount) * 100);
  const brand = config.brand
    ? `<span><b>${esc(config.brand.mark ?? "")}</b> ${esc(config.brand.name ?? "")}` +
      `${config.brand.suffix ? ` · ${esc(config.brand.suffix)}` : ""}</span>`
    : "<span></span>";
  const top =
    `<div class=top>${brand}` + `<span>${pad2(index + 1)} / ${esc(scene.chapter)}</span></div>`;
  const body = VISUAL_RENDERERS[scene.visual.type](scene, scene.visual);
  return (
    `<!doctype html><html><head><meta charset=utf-8><style>${CSS}</style></head>` +
    `<body>${top}${body}<div class=progress style='width:${pct}%'></div></body></html>`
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

async function screenshotScenes(scenes, workDir, config) {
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
      await page.setContent(frameHtml(index, scene, scenes.length, config), {
        waitUntil: "load",
      });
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

  const scriptPath = path.join(ROOT, "video-scripts", lang, `${slug}.json`);
  if (!existsSync(scriptPath)) {
    throw new Error(`script not found: ${path.relative(ROOT, scriptPath)}`);
  }
  const script = JSON.parse(readFileSync(scriptPath, "utf8"));
  if (script.slug !== slug) {
    throw new Error(`script slug "${script.slug}" does not match argument "${slug}"`);
  }
  validateScript(script);

  const hash = computeHash(script, config);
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
    const frames = await screenshotScenes(script.scenes, workDir, config);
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
