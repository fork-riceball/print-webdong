#!/usr/bin/env node
/**
 * Render a WebDong explainer video (format B) from a scene-script JSON.
 *
 * Usage:
 *   node scripts/render-videos.mjs <slug> [--dry-run] [--force] [--out-dir dir]
 *
 * Reads `video-scripts/zh-tw/<slug>.json`, screenshots each scene with
 * Playwright Chromium (1920x1080), synthesizes narration with Gemini TTS
 * (voice Orus), and assembles MP4 + poster JPG + WebVTT with ffmpeg.
 *
 * Render-once semantics: the output object keys embed a hash of
 * script + TEMPLATE_VERSION + VOICE + MODEL. If the MP4 already exists at
 * VIDEO_PUBLIC_BASE_URL, rendering is skipped (unless --force). Bump
 * TEMPLATE_VERSION to re-render everything after a visual/template change.
 *
 * Scene WAVs are cached under `.video-cache/<slug>/` keyed by a hash of
 * model+voice+style+narration, so re-runs do not re-burn TTS quota
 * (free tier: 3 requests/min, 10 requests/day/model).
 *
 * Ported from the prototype renderer (render_explainer.py): CSS, per-slug
 * visual payloads, generic cards/title fallback, caption sentence split,
 * and the fade/segment/concat ffmpeg arguments are kept faithful.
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
export const TEMPLATE_VERSION = "1";
export const VOICE = "Orus";
export const MODEL = "gemini-3.1-flash-tts-preview";
export const FALLBACK_MODEL = "gemini-2.5-flash-preview-tts";
export const STYLE =
  "Speak in natural everyday Taiwanese Mandarin with a Taipei accent, conversational " +
  "and warm, like a Taiwanese engineer explaining to a friend. No mainland accent, " +
  "no announcer tone.";
export const DEFAULT_PUBLIC_BASE_URL = "https://bucket-webdong.webdong.dev";

const ROOT = path.resolve(import.meta.dirname, "..");

// ---------------------------------------------------------------------------
// Pure helpers (unit-tested in scripts/render-videos.test.mjs)
// ---------------------------------------------------------------------------

/** Content hash naming a render: first 16 hex chars of sha256. */
export function computeHash(
  script,
  templateVersion = TEMPLATE_VERSION,
  voice = VOICE,
  model = MODEL,
) {
  return createHash("sha256")
    .update(JSON.stringify(script) + templateVersion + voice + model)
    .digest("hex")
    .slice(0, 16);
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

function table(scene, heads, rows, { suffix = "", sub = "" } = {}) {
  let body =
    `<h2>${esc(scene.headline)}${suffix}</h2><table><tr>` +
    heads.map((head) => `<th>${esc(head)}</th>`).join("") +
    "</tr>" +
    rows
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
  if (sub) body += `<p class=sub>${esc(sub)}</p>`;
  return body;
}

function outs(scene, items) {
  return (
    `<h2>${esc(scene.headline)}</h2><div class=outs>` +
    items
      .map(
        ([filename, code]) =>
          `<div class=out><div class=fn>${esc(filename)}</div><pre>${esc(code)}</pre></div>`,
      )
      .join("") +
    "</div>"
  );
}

function flow(scene, steps) {
  return (
    `<h2>${esc(scene.headline)}</h2><div class=flow>` +
    steps
      .map(
        ([num, title, text]) =>
          `<div class=step><div class=num>${num}</div><h3>${esc(title)}</h3><p>${esc(text)}</p></div>`,
      )
      .join("<div class=arrow>→</div>") +
    "</div>"
  );
}

function closing(scene, items, sub) {
  return (
    `<h2>${esc(scene.headline)}</h2><ul class=big>` +
    items
      .map((item, i) => `<li><b>${String(i + 1).padStart(2, "0")}</b>${esc(item)}</li>`)
      .join("") +
    `</ul><p class=sub>${esc(sub)}</p>`
  );
}

// Per-slug visual payloads for scenes whose content is not in the script JSON.
const PAYLOADS = {
  "design-token-sync-between-ui": {
    hook: (s) =>
      `<h1>${headlineHtml(s)}</h1><div class=btnrow>` +
      ["WEB", "DESKTOP", "MOBILE"]
        .map(
          (name, j) =>
            `<div class=device><div class='btn${j === 2 ? " wrong" : ""}'>送出</div>${name}</div>`,
        )
        .join("") +
      "</div>",
    solution: (s) => `<h2>${esc(s.headline)}</h2><div class=diagram>
      <div class=box><div class=num>格式</div><h3>DTCG</h3><p>令牌怎麼寫<br>JSON 格式，不綁工具</p></div><div class=arrow>→</div>
      <div class='box dark'><div class=num>匯出</div><h3>Style Dictionary</h3><p>讀同一份令牌<br>轉成各端檔案</p></div><div class=arrow>→</div>
      <div class=ends><div class=end>Web · CSS 變數</div><div class=end>iOS · Swift 常數</div><div class=end>Android · XML</div><div class=end>Desktop · JS 常數</div></div></div>`,
    token: (s) => `<h2>${esc(s.headline)}</h2><pre>{
  <span class=k>"color"</span>: { <span class=k>"$type"</span>: <span class=s>"color"</span>,
    <span class=k>"blue"</span>: { <span class=k>"600"</span>: { <span class=k>"$value"</span>: <span class=s>"#2563eb"</span> } },
<span class=hl>    <span class=k>"action"</span>: { <span class=k>"primary"</span>: { <span class=k>"$value"</span>: <span class=s>"{color.blue.600}"</span> } }</span>  },
  <span class=k>"space"</span>: { <span class=k>"4"</span>: { <span class=k>"$value"</span>: { <span class=k>"value"</span>: 1, <span class=k>"unit"</span>: <span class=s>"rem"</span> } } }
}</pre>`,
    transform: (s) =>
      table(
        s,
        ["名稱", "Web / CSS", "iOS / Swift", "Android"],
        [
          ["名稱", "--color-action-primary", "colorActionPrimary", "color_action_primary"],
          ["數值", "#2563eb", "UIColor(red: 0.145, …)", "#ff2563eb"],
          ["尺寸", "1rem", "CGFloat(16.00)", "16dp"],
        ],
        { suffix: "：名稱、數值、屬性" },
      ),
    outputs: (s) =>
      outs(s, [
        ["variables.css", "--color-action-primary:\n  var(--color-blue-600);"],
        ["DesignTokens.swift", "static let colorActionPrimary\n  = UIColor(red: 0.145, …)"],
        ["tokens.xml", '<color name="color_action_primary">\n  #ff2563eb</color>'],
        ["tokens.js", 'export const ColorActionPrimary\n  = "#2563eb";'],
      ]),
    cicd: (s) =>
      flow(s, [
        ["01", "改令牌、開 PR", ""],
        ["02", "CI 建置全部平台", "參照斷掉就擋下"],
        ["03", "合併後發版", "打版本號"],
        ["04", "各端更新依賴", "自己決定升級時機"],
        ["05", "各端 CI 檢查", "產出是否為最新"],
      ]),
    closing: (s) =>
      closing(
        s,
        [
          "命名治理——叫什麼、語意化到哪一層，是人的共識",
          "複合令牌——陰影、字體，各平台支援程度不一",
          "設計端來源——匯出格式乾不乾淨，影響整條管線",
        ],
        "完整設定與範例 → webdong.dev 文章原文",
      ),
  },
  grpc: {
    hook: (s) => `<h1>${headlineHtml(s)}</h1><div class=chips>
      <div class=chiprow><div class=chip>userId</div><div class=vs>vs</div><div class='chip bad'>customer_id</div><div class=vs>訂單服務 / 客戶服務</div></div>
      <div class=chiprow><div class=chip>contactEmail</div><div class=vs>vs</div><div class='chip bad'>email</div><div class=vs>同一個客戶，兩種講法</div></div></div>`,
    solution: (s) => `<h2>${esc(s.headline)}</h2><div class=diagram>
      <div class=box><div class=num>合約</div><h3>customer.proto</h3><p>與語言無關的介面定義<br>只有一份</p></div><div class=arrow>→</div>
      <div class='box dark'><div class=num>產生</div><h3>Codegen</h3><p>型別 + 客戶端<br>自動產生，不手寫</p></div><div class=arrow>→</div>
      <div class=ends><div class=end>Go · 型別 + Client</div><div class=end>TypeScript · 型別 + Client</div><div class=end>Java · 型別 + Client</div><div class=end>Python · 型別 + Client</div></div></div>`,
    contract: (s) => `<h2>${esc(s.headline)}</h2><pre><span class=k>message</span> Customer {
  <span class=k>string</span> id = 1;
  <span class=k>string</span> name = 2;
  <span class=k>string</span> email = 3;
<span class=hl>  <span class=k>string</span> phone_number = 4;  <span class=c>// 編號上線後不要改</span></span>}

<span class=k>service</span> CustomerService {
  <span class=k>rpc</span> GetCustomer(GetCustomerRequest)
      <span class=k>returns</span> (Customer);
}</pre>`,
    codegen: (s) =>
      flow(s, [
        ["01", "改 .proto", "合約先行"],
        ["02", "buf generate", "產生各語言程式碼"],
        ["03", "buf lint", "檢查命名風格"],
        ["04", "CI：buf breaking", "對照主分支"],
        ["05", "破壞性變更", "CI 直接擋下"],
      ]),
    usage: (s) =>
      outs(s, [
        ["client.go", "customer, err := client.GetCustomer(ctx, req)\n// 像呼叫本地函式"],
        ["getter", "customer.GetPhoneNumber()\n// 安全取值，不怕 nil"],
        ["server.go", "func (s *Server) GetCustomer(...) {\n  // 骨架已產生，邏輯自己填\n}"],
        ["deadline", "ctx deadline 跟著請求傳到下游\n// 不用自己約定 header"],
      ]),
    tradeoffs: (s) =>
      table(
        s,
        ["呼叫模式", "方向", "適合場景"],
        [
          ["Unary", "一問一答", "一般查詢"],
          ["Server streaming", "伺服器持續推送", "通知、即時更新"],
          ["Client streaming", "客戶端持續上傳", "大量資料上傳"],
          ["Bidirectional", "雙向串流", "即時互動"],
        ],
        { sub: "取捨：瀏覽器要靠代理、除錯不能直接 curl → 內部 gRPC，對外 OpenAPI" },
      ),
    closing: (s) =>
      closing(
        s,
        [
          "命名與欄位缺漏這類低級錯誤消失",
          "破壞性變更在 CI 就被擋下，不等上線",
          ".proto 本身就是人和 AI 共用的介面文件",
        ],
        "代價：多一層程式碼生成流程 → webdong.dev 文章原文",
      ),
  },
};

/** Full HTML document for one scene frame (1920x1080). */
export function frameHtml(slug, index, scene, sceneCount) {
  const pct = Math.trunc(((index + 1) / sceneCount) * 100);
  const top =
    `<div class=top><span><b>網頁東東</b> WebDong · 影片版</span>` +
    `<span>${String(index + 1).padStart(2, "0")} / ${esc(scene.chapter)}</span></div>`;
  const payload = PAYLOADS[slug]?.[scene.id];
  let body;
  if (payload) {
    body = payload(scene);
  } else if (scene.visual === "cards" && scene.cards?.length) {
    body =
      `<h2>${esc(scene.headline)}</h2><div class=cards>` +
      scene.cards
        .map(
          (card) =>
            `<div class=card><div class=num>${esc(card[0])}</div><h3>${esc(card[1])}</h3><p>${esc(card[2])}</p></div>`,
        )
        .join("") +
      "</div>";
  } else if (["title", "title-buttons", "closing"].includes(scene.visual)) {
    body = `<h1>${headlineHtml(scene)}</h1>`;
  } else {
    body = `<h2>${esc(scene.headline)}</h2>`;
  }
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
async function synthesize(narration, model, apiKey) {
  const prompt = `${STYLE}\n\nRead the following text aloud exactly as written:\n${narration}`;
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
            voiceConfig: { prebuiltVoiceConfig: { voiceName: VOICE } },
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
 * to FALLBACK_MODEL once. No other retry loops.
 */
async function synthesizeScenes(scenes, slug, apiKey) {
  const cacheDir = path.join(ROOT, ".video-cache", slug);
  mkdirSync(cacheDir, { recursive: true });
  const cacheFile = (scene, model) => {
    const key = createHash("sha256")
      .update([model, VOICE, STYLE, scene.narration].join("\0"))
      .digest("hex")
      .slice(0, 16);
    return path.join(cacheDir, `${scene.id}-${key}.wav`);
  };

  let currentModel = MODEL;
  let lastRequestStart = 0;
  const wavs = [];

  for (const scene of scenes) {
    // A previous run may have cached this scene under either model.
    const candidates = [...new Set([currentModel, MODEL, FALLBACK_MODEL])];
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
        const wav = await synthesize(scene.narration, currentModel, apiKey);
        const file = cacheFile(scene, currentModel);
        writeFileSync(file, wav);
        console.log(`tts ${scene.id} (${currentModel}, ${(wav.length / 1e6).toFixed(2)} MB)`);
        wavs.push(file);
        break;
      } catch (error) {
        if (isDailyQuota(error) || isModelUnavailable(error)) {
          if (currentModel !== FALLBACK_MODEL) {
            console.log(
              `tts ${scene.id}: ${currentModel} unavailable/daily quota hit, ` +
                `switching remaining scenes to ${FALLBACK_MODEL}`,
            );
            currentModel = FALLBACK_MODEL;
            lastRequestStart = 0; // quota is per model
            continue;
          }
          throw new Error(
            `TTS failed for scene ${scene.id}: daily quota exhausted on both ` +
              `${MODEL} and ${FALLBACK_MODEL} (10 req/day/model free tier). ` +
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

async function screenshotScenes(slug, scenes, workDir) {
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
      await page.setContent(frameHtml(slug, index, scene, scenes.length), {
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
  const options = { slug: null, dryRun: false, force: false, outDir: null };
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
      "usage: node scripts/render-videos.mjs <slug> [--dry-run] [--force] [--out-dir dir]",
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
  const { slug, dryRun, force, outDir: outDirArg } = parseArgs(process.argv.slice(2));
  const outDir = outDirArg ? path.resolve(process.cwd(), outDirArg) : path.join(ROOT, "dist-video");

  const scriptPath = path.join(ROOT, "video-scripts", "zh-tw", `${slug}.json`);
  if (!existsSync(scriptPath)) {
    throw new Error(`script not found: ${path.relative(ROOT, scriptPath)}`);
  }
  const script = JSON.parse(readFileSync(scriptPath, "utf8"));
  if (script.slug !== slug) {
    throw new Error(`script slug "${script.slug}" does not match argument "${slug}"`);
  }
  if (!Array.isArray(script.scenes) || script.scenes.length === 0) {
    throw new Error(`script ${slug} has no scenes`);
  }
  for (const scene of script.scenes) {
    for (const field of ["id", "chapter", "headline", "narration", "visual"]) {
      if (typeof scene[field] !== "string" || !scene[field]) {
        throw new Error(`scene ${scene.id ?? "?"} is missing string field "${field}"`);
      }
    }
  }

  const hash = computeHash(script);
  const keys = objectKeys(slug, hash);
  const publicBase = (process.env.VIDEO_PUBLIC_BASE_URL || DEFAULT_PUBLIC_BASE_URL).replace(
    /\/+$/,
    "",
  );
  const urls = {
    mp4: `${publicBase}/${keys.mp4}`,
    poster: `${publicBase}/${keys.poster}`,
    vtt: `${publicBase}/${keys.vtt}`,
  };

  console.log(`slug: ${slug}`);
  console.log(`hash: ${hash} (template v${TEMPLATE_VERSION}, voice ${VOICE}, model ${MODEL})`);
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
    voice: VOICE,
    model: MODEL,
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
    const frames = await screenshotScenes(slug, script.scenes, workDir);
    console.log(`frames: ${frames.length} screenshots (1920x1080)`);

    const wavs = await synthesizeScenes(script.scenes, slug, apiKey);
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
