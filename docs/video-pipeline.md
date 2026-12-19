# 文章影片管線（Video Pipeline）

把一篇文章做成 2–4 分鐘的解說影片：講稿 JSON → Gemini TTS 旁白（Orus）+
Playwright 場景截圖 → ffmpeg 組裝 → 上傳 R2 → frontmatter 貼回文章。
影片只渲染一次，網站 build 只嵌入 URL，不重渲染。

> 目前 print PR #22（`video` frontmatter + 播放器）尚未 merge / 同步到本 repo，
> `src/content.config.ts` 的 post schema 還不接受 `video` 欄位。所以 workflow
> 只把 frontmatter 片段寫進 run summary，不自動改文章、不開 PR。PR #22 同步後
> 再把片段貼進 zh-tw 文章即可。

## 新增一支影片

1. 寫講稿：`video-scripts/zh-tw/<slug>.json`（格式見下；可參考 `grpc.json`）。
2. 到 GitHub Actions 手動執行 **Render Video** workflow，輸入 `slug`。
3. workflow 渲染並上傳 MP4 / poster JPG / WebVTT 到 R2，run summary 會給
   URL 與 frontmatter 片段：

   ```yaml
   video:
     src: https://bucket-webdong.webdong.dev/videos/<slug>/<hash>.mp4
     poster: https://bucket-webdong.webdong.dev/videos/<slug>/<hash>.jpg
     duration: 187
   ```

4. print PR #22 同步後，把片段貼進 `src/content/post/zh-tw/<slug>/index.mdx`
   的 frontmatter。

## 講稿格式

```json
{
  "slug": "grpc",
  "lang": "zh-tw",
  "format": "explainer",
  "targetMinutes": [2, 4],
  "scenes": [
    {
      "id": "hook",
      "chapter": "前言",
      "visual": "title",
      "headline": "同一個客戶\n兩個服務講法不同",
      "narration": "旁白全文，逐字唸出。字幕依。！？切句。"
    },
    {
      "id": "problem",
      "chapter": "問題",
      "visual": "cards",
      "headline": "……",
      "cards": [["01", "卡片標題", "卡片內文"]],
      "narration": "……"
    }
  ]
}
```

- 每個 scene：`id`、`chapter`（右上角章節）、`visual`、`headline`、`narration`。
- 通用 visual：`title` / `title-buttons` / `closing`（大標題）、`cards`
  （需附 `cards` 三元組陣列）；其他 visual 值退回只有標題的版面。
- `grpc` 與 `design-token-sync-between-ui` 有專屬場景圖（程式碼、表格、流程…），
  定義在 `scripts/render-videos.mjs` 的 `PAYLOADS`。新 slug 若要專屬圖，
  在 `PAYLOADS` 加一組以 scene `id` 為 key 的函式；不加就用通用版面。

## Render-once / hash 語意

- 物件 key：`videos/<slug>/<hash>.{mp4,jpg,vtt}`，
  `hash = sha256(講稿 JSON + TEMPLATE_VERSION + VOICE + MODEL)` 前 16 碼。
- 渲染前先 `HEAD <VIDEO_PUBLIC_BASE_URL>/videos/<slug>/<hash>.mp4`：
  存在就跳過渲染與上傳（workflow 直接結束並在 summary 給片段）。
- 改講稿 → hash 變 → 新物件、重新渲染；舊物件留在 R2 不刪（可手動清）。
- 改視覺模板要讓全部影片重渲染：bump `scripts/render-videos.mjs` 的
  `TEMPLATE_VERSION`。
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

## TTS 配額注意

Gemini TTS 免費層：**3 requests/分鐘、10 requests/天/model**。
一支影片約 8 個 scene = 8 次請求，差不多吃掉一整天的主 model 配額。

- 渲染器逐 scene 循序請求並節流（間隔 ≥21 秒）；per-minute 429 等 65 秒重試一次。
- 每日配額用完或 model 不可用時，剩餘 scene 自動改用 fallback model
  `gemini-2.5-flash-preview-tts`（另一份每日配額）一次；兩個都用完就明確失敗。
- scene WAV 快取在 `.video-cache/<slug>/`（以 model+voice+style+旁白 hash 為 key），
  本機重跑不會重燒配額。CI 是乾淨環境、沒有快取，所以 workflow 失敗重跑會
  重新請求未上傳的 scene——渲染產物有存成 workflow artifact，可先下載備用。

## 本機執行

```sh
# 只看 hash / key / URL / 是否跳過，不呼叫 TTS、不需要 GEMINI_API_KEY
node scripts/render-videos.mjs grpc --dry-run

# 真渲染（需 ffmpeg、Noto Sans CJK TC 字型、Playwright Chromium）
pnpm exec playwright install chromium
GEMINI_API_KEY=... node scripts/render-videos.mjs grpc            # 輸出 dist-video/
GEMINI_API_KEY=... node scripts/render-videos.mjs grpc --force    # 已存在也重渲染
node scripts/render-videos.mjs grpc --out-dir /tmp/out            # 自訂輸出目錄
```

產物：`dist-video/<hash>.mp4`、`<hash>.jpg`（第一幕 poster）、`<hash>.vtt`
（字幕，另有燒入 MP4 的 ASS 字幕），以及 `dist-video/render-result.json`
manifest（keys / URLs / duration / skipped / frontmatter 片段），workflow 靠它
決定上傳與 summary 內容。
