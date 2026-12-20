# Print

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/hero-dark.svg">
  <img alt="Print — 為雙語技術作者打造的 TUI 風格 Astro 部落格主題" src="./docs/hero-light.svg">
</picture>

[English](./README.md) · **繁體中文** · [简体中文](./README.zh-CN.md)

TUI 風格的 Astro v7 部落格主題，為雙語技術作者打造。

- **EN / 简体中文 / 繁體中文**開箱即用
- **Mermaid → 靜態 SVG**，零 client JS
- **SEO/GEO 全包**：`llms.txt`、JSON-LD、hreflang sitemap、RSS

[**線上 Demo**](https://riceball-tw.github.io/print/zh-tw/) · [English demo](https://riceball-tw.github.io/print/en/) · [简体中文 demo](https://riceball-tw.github.io/print/zh-cn/) · [Astro 主題目錄](https://astro.build/themes/details/print/)

```sh
npm create astro@latest -- --template riceball-tw/print
```

![Print 文章頁：Expressive Code 程式碼高亮、分類側邊欄與 TUI 導覽](./public/demo.jpg)

## 功能

- **TUI 美學** — 閃爍游標、`[括號]` 導覽、明亮與深色主題
- **[Mermaid](https://riceball-tw.github.io/print/en/posts/mermaid-gallery/)** — 30+ 種圖表，建置時渲染靜態 SVG，0 JS
- **[Expressive Code](https://riceball-tw.github.io/print/en/posts/expressive-code-demo/)** — 外框、行標記、複製按鈕
- **i18n** — English、简体中文、繁體中文；各語言 RSS + hreflang
- **文章 + 短帖** — 兩種內容類型，各有索引與分類頁
- **SEO/GEO** — `llms.txt`、JSON-LD 作者身分、sitemap `lastmod`、自動 OG 圖片
- **任意部署** — GitHub Pages 或 Cloudflare Pages，一個 workflow

## 快速開始

```sh
npm create astro@latest -- --template riceball-tw/print
cd <your-project>
pnpm install
pnpm run dev        # http://localhost:4321
```

自訂方式、內容寫作格式、部署與 OG 圖片設定，請見 [英文 README](./README.md)。

## 文章影片

文章可以附上預先渲染好的影片版（例如用自己的管線渲染一次、放在 CDN 或物件儲存的短講解影片）。在 frontmatter 加上選填的 `video`，主題會在文章標題下方顯示一列精簡的影片列，點擊後展開播放器（`preload="none"`，讀者按下播放前不會下載任何東西），並在文章 JSON-LD 中加入 `VideoObject`。主題在建置網站時不會渲染影片，影片如何產生由你決定。

```mdx
---
video:
  src: "https://media.example.com/posts/hello.mp4" # 絕對網址或站內相對路徑
  poster: "https://media.example.com/posts/hello.jpg" # 選填
  duration: 167 # 選填，秒
---
```

不設定 `video` 時，文章顯示與原本完全相同。

## 使用 Print 的網站

- [WebDong / 網頁東東](https://www.webdong.dev/zh-tw/) — 作者本人的三語部落格（EN / 简体中文 / 繁體中文），已遷移到 Print

你的網站也用 Print 嗎？歡迎開 PR 把它加進來。

## 授權

MIT

---

如果 Print 幫你省了時間，給這個 repo 一顆 ⭐ 能讓更多作者找到它。
