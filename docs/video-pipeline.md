# 文章影片管線（Video Pipeline）

把一篇文章做成 2–4 分鐘的解說影片：講稿 JSON → Gemini TTS 旁白（Orus）+
Playwright 場景截圖 → ffmpeg 組裝 → 上傳 R2 → frontmatter 貼回文章。
影片只渲染一次，網站 build 只嵌入 URL，不重渲染。

> print PR #22（`video` frontmatter + 播放器）已 merge 並同步到本 repo
> （PR #14）。workflow 把 frontmatter 片段寫進 run summary，貼進 zh-tw
> 文章即可；不自動改文章、不開 PR。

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

4. 把片段貼進 `src/content/post/zh-tw/<slug>/index.mdx`
   的 frontmatter。

## 講稿格式

原則：**JSON 純內容、渲染器純通用**。`scripts/render-videos.mjs` 只認識
scene 類型，不認識任何文章；旁白、標題、圖表、程式碼、表格全部寫在
`video-scripts/<lang>/<slug>.json`。站台層級設定（品牌字樣、voice、model、
style、公開 base URL、預設 lang）在 `video-scripts/config.json`。
新增一支影片 = 新增一個 JSON，不改渲染器。

```json
{
  "slug": "my-post",
  "lang": "zh-tw",
  "format": "explainer",
  "targetMinutes": [2, 4],
  "scenes": [
    {
      "id": "hook",
      "chapter": "前言",
      "headline": "大標題\n可換行",
      "visual": { "type": "title", "sub": "副標（選填）" },
      "narration": "旁白全文，逐字唸出。字幕依。！？切句。"
    }
  ]
}
```

每個 scene：`id`（唯一）、`chapter`（右上角章節）、`headline`、
`visual`（物件，見下）、`narration`。驗證失敗會指出 scene id 與缺的欄位；
未知 `type` 會列出支援清單。

### visual 類型

| type      | 內容欄位                                                                                 |
| --------- | ---------------------------------------------------------------------------------------- |
| `title`   | `sub?`                                                                                   |
| `compare` | `rows: [{left, right, note?, bad?}]` 左右 chip 對照，預設右邊標紅，`bad:"left"` 改標左邊 |
| `buttons` | `label`, `items: [{name, label?, color?}]` 一排按鈕（同元件跨平台）                      |
| `cards`   | `items: [{num?, title, text}]`                                                           |
| `diagram` | `boxes: [{label?, title, text, dark?}]`, `ends?: [string]` 箱子→箱子→右欄，箭頭自動      |
| `code`    | `code`, `keywords?: [string]`, `highlight?: string`（code 內要反白的原文片段）           |
| `table`   | `headers`, `rows`, `headlineSuffix?`, `sub?`（第一欄一般字體，其餘 mono）                |
| `flow`    | `steps: [{num?, title, text}]`                                                           |
| `outputs` | `items: [{name, code}]` 命名輸出面板格                                                   |
| `list`    | `items: [string]`, `sub?` 自動編號清單（總結用）                                         |

`code` 的上色是通用規則：`//` 註解、字串（後接 `:` 的視為 key）、
以及 `keywords` 列出的字。文字欄位中的 `\n` 會換行（headline、diagram
的 `text`、cards 的 `title`）。

範例（各類型一個 scene 片段）：

```json
{ "type": "compare", "rows": [{ "left": "oldName", "right": "new_name", "note": "同一欄位" }] }
{ "type": "buttons", "label": "送出", "items": [{ "name": "WEB" }, { "name": "APP", "color": "#7c3aed" }] }
{ "type": "cards", "items": [{ "title": "痛點一", "text": "說明" }] }
{ "type": "diagram", "boxes": [{ "label": "輸入", "title": "來源", "text": "一份定義" }, { "label": "輸出", "title": "產生器", "text": "自動產生", "dark": true }], "ends": ["Web", "iOS"] }
{ "type": "code", "keywords": ["message"], "code": "message Foo {\n  string id = 1;\n}", "highlight": "  string id = 1;" }
{ "type": "table", "headers": ["項目", "Web"], "rows": [["名稱", "--x"]], "sub": "備註" }
{ "type": "flow", "steps": [{ "title": "改定義", "text": "先行" }, { "title": "CI 檢查", "text": "" }] }
{ "type": "outputs", "items": [{ "name": "out.css", "code": "--x: 1;" }] }
{ "type": "list", "items": ["重點一", "重點二"], "sub": "原文連結提示" }
```

完整實例見 `video-scripts/zh-tw/` 下既有講稿。

### 新增 visual 類型

只有出現現有類型表達不了的畫面時才需要：在 `scripts/render-videos.mjs`
的 `VISUAL_RENDERERS` 加一個 `(scene, visual) => html` 函式、在
`REQUIRED_FIELDS` 登記必填欄位、補上表與範例、bump `TEMPLATE_VERSION`。
既有講稿不受影響。

## Render-once / hash 語意

- 物件 key：`videos/<slug>/<hash>.{mp4,jpg,vtt}`，
  `hash = sha256(講稿 JSON + config.json + TEMPLATE_VERSION)` 前 16 碼。
  改任何畫面內容都在講稿 JSON 裡，所以 hash 一定跟著變，不會漏。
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

## 附錄：render-video.yml 全文

Muse GitHub App 目前沒有 workflows 權限，推不上這個檔案；授權後可由 Muse 補推，或手動建立 `.github/workflows/render-video.yml` 並貼上以下內容：

````yaml
name: Render Video

# Manual only: renders one article explainer video from
# video-scripts/zh-tw/<slug>.json and uploads it to R2. Render-once — if the
# content-hashed MP4 already exists at VIDEO_PUBLIC_BASE_URL, the renderer
# skips and nothing is uploaded. See docs/video-pipeline.md.
on:
  workflow_dispatch:
    inputs:
      slug:
        description: "Post slug (video-scripts/zh-tw/<slug>.json)"
        required: true
        type: string

# Not used yet (the workflow only writes a step summary); reserved for
# auto-opening a frontmatter PR once the print video schema syncs here.
permissions:
  contents: write
  pull-requests: write

concurrency:
  group: render-video-${{ inputs.slug }}
  cancel-in-progress: false

jobs:
  render:
    runs-on: ubuntu-latest
    timeout-minutes: 30
    steps:
      - uses: actions/checkout@v6

      - uses: pnpm/action-setup@v6
        with:
          version: 10.33.0

      - uses: actions/setup-node@v7
        with:
          node-version: 22
          cache: pnpm

      # Fail before burning any TTS quota if the upload target is unset.
      - name: Check R2_BUCKET variable
        env:
          R2_BUCKET: ${{ vars.R2_BUCKET }}
        run: |
          if [ -z "$R2_BUCKET" ]; then
            echo "::error::Repository variable R2_BUCKET is not set. Set it to the R2 bucket behind bucket-webdong.webdong.dev (Settings > Secrets and variables > Actions > Variables). See docs/video-pipeline.md."
            exit 1
          fi

      - run: pnpm install --frozen-lockfile

      - name: Install Playwright Chromium
        run: pnpm exec playwright install --with-deps chromium

      # ffmpeg assembles the video and burns captions; fonts-noto-cjk
      # provides Noto Sans CJK TC for scene screenshots and burned captions.
      - name: Install ffmpeg and CJK fonts
        run: |
          sudo apt-get update
          sudo apt-get install -y ffmpeg fonts-noto-cjk

      - name: Render video
        env:
          SLUG: ${{ inputs.slug }}
          GEMINI_API_KEY: ${{ secrets.GEMINI_API_KEY }}
          # Optional; empty falls back to https://bucket-webdong.webdong.dev
          VIDEO_PUBLIC_BASE_URL: ${{ vars.VIDEO_PUBLIC_BASE_URL }}
        run: node scripts/render-videos.mjs "$SLUG" --out-dir dist-video

      # Keep the rendered files downloadable in case the R2 upload fails,
      # so a retry does not have to re-burn TTS quota.
      - name: Upload rendered files as artifact
        if: hashFiles('dist-video/render-result.json') != ''
        uses: actions/upload-artifact@v4
        with:
          name: video-${{ inputs.slug }}
          path: dist-video

      - name: Upload to R2
        env:
          R2_BUCKET: ${{ vars.R2_BUCKET }}
          CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}
          CLOUDFLARE_ACCOUNT_ID: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
        run: |
          manifest=dist-video/render-result.json
          if [ "$(jq -r .skipped "$manifest")" = "true" ]; then
            echo "Video already exists at $(jq -r .urls.mp4 "$manifest"); skipping upload."
            exit 0
          fi
          upload() {
            # $1 = manifest kind (mp4|poster|vtt), $2 = content type
            key="$(jq -r ".keys.$1" "$manifest")"
            file="$(jq -r ".files.$1" "$manifest")"
            echo "Uploading $file -> $R2_BUCKET/$key ($2)"
            pnpm dlx wrangler@4 r2 object put "$R2_BUCKET/$key" \
              --file "$file" --remote --content-type "$2"
          }
          upload mp4 video/mp4
          upload poster image/jpeg
          upload vtt text/vtt

      - name: Write summary
        if: hashFiles('dist-video/render-result.json') != ''
        env:
          SLUG: ${{ inputs.slug }}
        run: |
          manifest=dist-video/render-result.json
          {
            echo "## Video: $SLUG"
            echo
            if [ "$(jq -r .skipped "$manifest")" = "true" ]; then
              echo "Already rendered (hash \`$(jq -r .hash "$manifest")\`); render and upload skipped."
            else
              echo "Rendered and uploaded (hash \`$(jq -r .hash "$manifest")\`, duration $(jq -r .duration "$manifest")s)."
            fi
            echo
            echo "- MP4: $(jq -r .urls.mp4 "$manifest")"
            echo "- Poster: $(jq -r .urls.poster "$manifest")"
            echo "- WebVTT: $(jq -r .urls.vtt "$manifest")"
            echo
            echo "Paste into the zh-tw post frontmatter (this workflow does not edit the post or open a PR):"
            echo
            echo '```yaml'
            jq -r .frontmatter "$manifest"
            echo '```'
          } >> "$GITHUB_STEP_SUMMARY"
````
