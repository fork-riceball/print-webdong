# 文章影片管線（Video Pipeline）

把一篇文章做成 2–4 分鐘的解說影片：HTML 場景 + Gemini TTS 旁白（Orus）→
產生 HyperFrames composition（場景/字幕/音訊 timed clips）→
HyperFrames 渲染 MP4 → 上傳 R2 → frontmatter 貼回文章。
HyperFrames 是 heygen-com/hyperframes（Apache-2.0），版本 pin 在
`package.json` devDependency 與 `scripts/render-videos.mjs` 的
`HYPERFRAMES_VERSION`（0.10.56），兩處要一起改。
影片只渲染一次，網站 build 只嵌入 URL，不重渲染。

> print PR #22（`video` frontmatter + 播放器）已 merge 並同步到本 repo
> （PR #14）。workflow 把 frontmatter 片段寫進 run summary，貼進 zh-tw
> 文章即可；不自動改文章、不開 PR。

## 新增一支影片

1. 建資料夾 `video-scripts/<lang>/<slug>/`（語言必須先在
   `video-scripts/config.json` 的 `languages` 定義 voice/style，未定義直接
   報錯、不會借用其他語言的聲音），裡面兩個檔案（格式見下；
   可參考 `zh-tw/design-token-sync-between-ui/`）：`scenes.html` +
   `narration.json`。每個語言版本是獨立資料夾、獨立旁白稿，不自動翻譯。
2. 到 GitHub Actions 手動執行 **Render Video** workflow，輸入 `slug`
   與 `lang`（預設 `zh-tw`）。
3. workflow 渲染並上傳 MP4 / poster JPG / WebVTT 到 R2，run summary 會給
   URL 與 frontmatter 片段：

   ```yaml
   video:
     src: https://bucket-webdong.webdong.dev/videos/<slug>/<lang>/<hash>.mp4
     poster: https://bucket-webdong.webdong.dev/videos/<slug>/<lang>/<hash>.jpg
     duration: 187
   ```

4. 把片段貼進 `src/content/post/<lang>/<slug>/index.mdx`
   的 frontmatter。

## 講稿格式：HTML 場景資料夾

原則：**講稿想畫什麼就畫什麼，渲染器純通用**。沒有 scene 類型、沒有
自訂 JSON schema——一支影片就是一個資料夾：

```text
video-scripts/
  config.json            站台設定（model/base URL 全域；voice/style 分語言，品牌可分語言覆寫）
  theme.css              共用主題與 helper classes（選用，非強制）
  <lang>/<slug>/         每個語言版本一個資料夾（目前 zh-tw、zh-cn、en 有定義）
    scenes.html          每個 scene 一個 <section>，自由 HTML/CSS/SVG
    narration.json       { "<scene id>": "旁白全文" }
```

`scenes.html` 是完整 HTML 文件，直接用瀏覽器打開就能預覽全部場景
（上下堆疊的 1920×1080 frame；渲染器加的 chrome 不會出現在預覽裡，
位置是近似值，渲染結果為準）：

```html
<!doctype html>
<html lang="zh-tw">
<head>
<meta charset="utf-8">
<title>my-post — video scenes</title>
<link rel="stylesheet" href="../../theme.css">
</head>
<body>
  <section data-scene="hook" data-chapter="前言">
    <h1>大標題<br>可換行</h1>
    <p class="sub">副標</p>
  </section>

  <section data-scene="detail" data-chapter="細節">
    <h2>想畫什麼都可以</h2>
    <style>.mine { display: grid; grid-template-columns: 1fr 2fr; }</style>
    <div class="mine">…任意 HTML / SVG / inline style…</div>
  </section>
</body>
</html>
```

```json
{
  "hook": "旁白全文，逐字唸出。字幕依。！？切句。",
  "detail": "第二幕旁白。"
}
```

規則只有三條，驗證失敗會指出 scene id：

- 每個 `<section data-scene="id" data-chapter="章節">` 是一個 scene，
  id 唯一；`data-chapter` 顯示在右上角。
- `narration.json` 每個 scene id 都要有旁白，不能多出對不到的 key。
- scene 內容不能超出 1920×1080 frame——渲染前跑 `hyperframes inspect`
  做 layout 檢查，有溢出直接失敗，不會默默裁掉。
- scene 內可以放 seekable 動畫（CSS animation / WAAPI / GSAP paused
  timeline）；靜態場景不需要，composition 預設 `data-no-timeline`。
- **Reveal-sync**：元素加 `data-at="0.4"`，旁白唸到該 scene 的 40% 時
  才淡入（`vd-reveal` keyframes 在 theme.css）；加
  `data-reveal="highlight"` 則元素全程可見、到時亮起 accent 外框並
  停留在反白狀態。渲染器把 `data-at` 換算成 composition 絕對時間的
  CSS animation-delay（跟字幕同一套字數比例估計，不是語音對齊）。
  值超出 0..1 或 `data-reveal` 不是 reveal/highlight 會在 layout
  inspect 階段（TTS 之前）直接報錯。

講稿撰寫規則（v2，2026-12-28 batch 1 自我檢討後）：

- scene 數跟文章走（約 6–10），不要為了湊滿固定幕數/字數寫填充句。
- 旁白句子 ≤ 約 30 字，寫完唸一遍；不要唸程式碼語法，畫面顯示就好。
- 開頭是痛點或問題；結尾給結論/判斷，不要叫讀者「回去讀原文」
  （影片就嵌在文章裡）。
- 畫面文字每幕 ≤ 約 48 字（程式碼幕例外）：標題＋標籤就好，細節交給
  旁白。影片多半在文章欄寬/手機上看，1920px 下好看不算數。渲染時
  超標會印 warn（舊講稿不擋渲染）。
- 第一人稱要一致：合成語音唸「我」像冒充作者，個人經驗改用「作者」
  或中性敘述，個人/觀點文章先決定敘事方式再寫。

### Chrome 契約

渲染器擁有 frame 的固定部分，作者只寫 scene body：

| 部分                     | 誰負責                                   |
| ------------------------ | ---------------------------------------- |
| 上方品牌列 + 章節        | 渲染器（品牌在 `config.json`）           |
| 下方進度條               | 渲染器                                   |
| 燒入字幕                 | 渲染器（依 `narration.json` 切句計時）   |
| scene 內容（`<section>` 內） | 作者，任意 HTML/CSS/SVG              |

`<section>` 內的 `<style>` 只影響該 scene；放在所有 `<section>` 之外的
頂層 `<style>` 套用到全部 scene。巢狀 `<section>` 算 scene body 的一部分。

### theme.css helper classes

`video-scripts/theme.css` 提供共用外觀，**選用、非強制**——不用也行，
用 inline style 或自己的 `<style>` 覆寫也行：

| class | 用途 |
| ----- | ---- |
| `h1` / `h2` / `.sub` | 大標題 / 場景標題 / 副標 |
| `.cards` > `.card`（`.num`、`h3`、`p`） | 並排卡片 |
| `.diagram` > `.box`（`.dark`）+ `.arrow` + `.ends` > `.end` | 箱子→箱子→右欄流程圖 |
| `.flow` > `.step` + `.arrow` | 步驟列 |
| `.chips` > `.chiprow` > `.chip`（`.bad`）+ `.vs` | 左右對照 chip |
| `.btnrow` > `.device` > `.btn`（`.wrong`） | 跨平台按鈕列 |
| `pre`（`.k` keyword/key、`.s` string、`.c` comment、`.hl` 反白行） | 程式碼面板，上色自己標 `<span>` |
| `table`（`td.mono`） | 表格 |
| `.outs` > `.out`（`.fn` + `pre`） | 命名輸出面板格 |
| `ul.big` > `li`（`b` 編號） | 編號清單（總結用） |

完整實例見 `video-scripts/zh-tw/design-token-sync-between-ui/scenes.html`。

注意：改 `theme.css` 會改變**全部**影片的 hash（見下），等於全部重渲染；
只想改一支影片的外觀，把樣式寫在該影片的 `scenes.html` 裡。

## Render-once / hash 語意

- 物件 key：`videos/<slug>/<lang>/<hash>.{mp4,jpg,vtt}`（一篇文章的
  所有語言版本在同一個 slug 資料夾下；未來要加 variant 可在 lang 後再加一層），
  `hash = sha256(scenes.html + narration.json + lang + 該語言的
  voice/style/model/品牌設定 + theme.css + TEMPLATE_VERSION)` 前 16 碼。
  改任何畫面、旁白或該語言設定，hash 一定跟著變；改其他語言的設定不影響。
- 渲染前先 `HEAD <VIDEO_PUBLIC_BASE_URL>/videos/<slug>/<lang>/<hash>.mp4`：
  存在就跳過渲染與上傳（workflow 直接結束並在 summary 給片段）。
- 改講稿 → hash 變 → 新物件、重新渲染；舊物件留在 R2 不刪（可手動清）。
- 改渲染器本身的 chrome/組裝方式要讓全部影片重渲染：bump
  `scripts/render-videos.mjs` 的 `TEMPLATE_VERSION`。
- 強制重渲染同一份講稿：本機加 `--force`，或先刪 R2 上該物件再跑 workflow。

## 必要的 secrets / variables

GitHub repo Settings → Secrets and variables → Actions：

| 名稱                    | 類型                   | 說明                                                                                   |
| ----------------------- | ---------------------- | -------------------------------------------------------------------------------------- |
| `GEMINI_API_KEY`        | secret（新增）         | Gemini TTS 用                                                                          |
| `CLOUDFLARE_API_TOKEN`  | secret（既有）         | Pages deploy 共用；**需加 R2 Edit 權限**才能上傳                                       |
| `CLOUDFLARE_ACCOUNT_ID` | secret（既有）         | 同上                                                                                   |
| `R2_BUCKET`             | variable（新增，必填） | `bucket-webdong.webdong.dev` 背後的 R2 bucket 名稱；未設定 workflow 會在渲染前直接失敗 |
| `VIDEO_PUBLIC_BASE_URL` | variable（選填）       | 影片公開 base URL，預設 `https://bucket-webdong.webdong.dev`                           |

## TTS model 與配額注意

Model：`gemini-3.8-flash-tts`（`config.json` 的 `model`，全語言共用）。
舊的 `gemini-3.1-flash-tts-preview` 已排定 2027-01-30 關閉。
3.8 的請求格式不同：旁白是逐字稿，style 指示放 `speechMetadata.style`
（寫進文字可能會被唸出來）；unary 回應是完整 WAV（舊 model 是 raw PCM），
渲染器兩種都處理。換 model 會改變 hash，下一支渲染是新 key，需更新
post frontmatter。

計費（付費層）：audio output $9 / 1M tokens（至 2026-12-31，之後 $18），
audio token 以 25 tokens/秒計，一支 2.5 分鐘影片約 US$0.04–0.08。
注意 billing/prepay：專案若已連結 billing 但預付餘額為 0，API 回
HTTP 402（prepayment credits depleted），渲染器會明確失敗、不重試；
渲染前先在 AI Studio Billing 確認餘額。

Gemini TTS 免費層：**3 requests/分鐘、10 requests/天/model**。
一支影片約 8 個 scene = 8 次請求，差不多吃掉一整天的主 model 配額。

- 渲染器逐 scene 循序請求並節流（間隔 ≥21 秒）；per-minute 429 等 65 秒重試一次。
- **全片鎖定單一 model**：每日配額用完或 model 不可用時直接明確失敗，
  不中途切換 fallback model——不同 model 聽起來是不同聲音，混在一支影片裡
  每幕都不一樣。已快取的 scene 保留，隔天重跑只補缺的；真要換 model，
  改 `config.json` 的 `model` 整支重產。
- 每幕旁白組裝前做 loudness normalization（ffmpeg loudnorm，-16 LUFS），
  逐幕生成造成的音量落差先拉平。
- scene WAV 快取在 `.video-cache/<lang>/<slug>/`（以 lang+model+voice+style+旁白 hash 為 key），
  本機重跑不會重燒配額。CI 是乾淨環境、沒有快取，所以 workflow 失敗重跑會
  重新請求未上傳的 scene。渲染產物不存 workflow artifact、直接上傳 R2；
  上傳失敗就重跑 workflow（hash 相同、已上傳的會跳過）。

## 本機執行

```sh
# 只看 hash / key / URL / 是否跳過，不呼叫 TTS、不需要 GEMINI_API_KEY
node scripts/render-videos.mjs design-token-sync-between-ui --dry-run
node scripts/render-videos.mjs design-token-sync-between-ui --lang en --dry-run  # 指定語言

# 真渲染（需 ffmpeg/ffprobe、Noto Sans CJK TC 字型；HyperFrames 會自己
# 下載 chrome-headless-shell 到 ~/.cache/hyperframes，首次約 286MB）
pnpm exec hyperframes browser ensure
GEMINI_API_KEY=... node scripts/render-videos.mjs design-token-sync-between-ui            # 輸出 dist-video/
GEMINI_API_KEY=... node scripts/render-videos.mjs design-token-sync-between-ui --force    # 已存在也重渲染
node scripts/render-videos.mjs design-token-sync-between-ui --out-dir /tmp/out            # 自訂輸出目錄

# 渲染器單元測試（解析/驗證/hash/chrome）
node --test scripts/render-videos.test.mjs
```

產物：`dist-video/<hash>.mp4`（12fps、CRF 23；字幕是 composition 裡的
timed clips 直接燒入）、`<hash>.jpg`（poster，取 MP4 第 1 秒）、
`<hash>.vtt`，以及 `dist-video/render-result.json`
manifest（keys / URLs / duration / skipped / frontmatter 片段），workflow 靠它
決定上傳與 summary 內容。

## CI workflow

Workflow 定義在 `.github/workflows/render-video.yml`，是唯一來源——
本文件只描述行為與環境設定，不複製 YAML 內容，避免兩邊不一致。
它是手動觸發（`workflow_dispatch`），輸入 `slug` 與 `lang`（預設
`zh-tw`，`zh-cn` / `en` 亦可）後渲染該文章該語言的影片、
直接上傳 R2（不經 workflow artifact），並把 frontmatter 片段寫進
run summary；不會自動改文章或開 PR。
