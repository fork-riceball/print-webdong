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

1. 建資料夾 `video-scripts/zh-tw/<slug>/`，裡面兩個檔案（格式見下；
   可參考 `design-token-sync-between-ui/`）：`scenes.html` + `narration.json`。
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

## 講稿格式：HTML 場景資料夾

原則：**講稿想畫什麼就畫什麼，渲染器純通用**。沒有 scene 類型、沒有
自訂 JSON schema——一支影片就是一個資料夾：

```text
video-scripts/
  config.json            站台設定（品牌字樣、voice、model、style、base URL）
  theme.css              共用主題與 helper classes（選用，非強制）
  zh-tw/<slug>/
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

- 物件 key：`videos/<slug>/<hash>.{mp4,jpg,vtt}`，
  `hash = sha256(scenes.html + narration.json + config.json + theme.css
  + TEMPLATE_VERSION)` 前 16 碼。改任何畫面或旁白，hash 一定跟著變。
- 渲染前先 `HEAD <VIDEO_PUBLIC_BASE_URL>/videos/<slug>/<hash>.mp4`：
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
node scripts/render-videos.mjs design-token-sync-between-ui --dry-run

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

## 附錄：render-video.yml 全文

Muse GitHub App 目前沒有 workflows 權限，推不上這個檔案；授權後可由 Muse 補推，或手動建立 `.github/workflows/render-video.yml` 並貼上以下內容：

````yaml
name: Render Video

# Manual only: renders one article explainer video from
# video-scripts/zh-tw/<slug>/ and uploads it to R2. Render-once — if the
# content-hashed MP4 already exists at VIDEO_PUBLIC_BASE_URL, the renderer
# skips and nothing is uploaded. See docs/video-pipeline.md.
on:
  workflow_dispatch:
    inputs:
      slug:
        description: "Post slug (video-scripts/zh-tw/<slug>/)"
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

      # HyperFrames captures frames in its own chrome-headless-shell
      # (downloaded to ~/.cache/hyperframes) and encodes with ffmpeg;
      # fonts-noto-cjk provides Noto Sans CJK TC for scenes and captions.
      - name: Install HyperFrames browser
        run: pnpm exec hyperframes browser ensure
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
