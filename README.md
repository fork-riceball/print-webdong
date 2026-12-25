# Print

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/hero-dark.svg">
  <img alt="Print — a TUI-inspired Astro blog theme for bilingual technical writers" src="./docs/hero-light.svg">
</picture>

**English** · [繁體中文](./README.zh-TW.md) · [简体中文](./README.zh-CN.md)

A TUI-inspired Astro v7 blog theme for bilingual technical writers.

- **Built-in i18n** — multilingual out of the box
- **Mermaid → static SVG**, zero client JS
- **SEO/GEO handled**: `llms.txt`, JSON-LD, hreflang sitemap, RSS

[**Live demo**](https://riceball-tw.github.io/print/en/) · [繁體中文 demo](https://riceball-tw.github.io/print/zh-tw/) · [简体中文 demo](https://riceball-tw.github.io/print/zh-cn/) · [Astro theme catalog](https://astro.build/themes/details/print/)

```sh
npm create astro@latest -- --template riceball-tw/print
```

![Print article page with Expressive Code highlighting, category sidebar, and TUI navigation](./public/demo.jpg)

## Features

- **TUI aesthetic** — blinking cursor, `[bracketed]` nav, light & dark
- **[Mermaid](https://riceball-tw.github.io/print/en/posts/mermaid-gallery/)** — 30+ diagram types, static SVG at build time, 0 JS
- **[Expressive Code](https://riceball-tw.github.io/print/en/posts/expressive-code-demo/)** — frames, line markers, copy button
- **i18n** — multilingual routing, per-language RSS + hreflang
- **Posts + notes** — two content types, each with index/category pages
- **SEO/GEO** — `llms.txt`, JSON-LD author identity, sitemap `lastmod`, generated OG images
- **Deploy anywhere** — GitHub Pages or Cloudflare Pages, one workflow

## Getting Started

Scaffold a new site from the theme:

```sh
npm create astro@latest -- --template riceball-tw/print
cd <your-project>
pnpm install
pnpm run dev        # http://localhost:4321
```

Or clone this repo directly if you want to hack on the theme itself:

```sh
git clone https://github.com/riceball-tw/print.git .
pnpm install
pnpm run dev
```

### Commands

| Command          | Action                                         |
| :--------------- | :--------------------------------------------- |
| `pnpm dev`       | Starts the dev server at `localhost:4321`      |
| `pnpm build`     | Builds the production site into `./dist/`      |
| `pnpm preview`   | Previews the production build locally          |
| `pnpm test`      | Runs the Vitest unit tests                     |
| `pnpm test:e2e`  | Builds the site and runs the Playwright suites |
| `pnpm typecheck` | Runs `astro check`                             |
| `pnpm lint`      | Runs oxlint                                    |
| `pnpm fmt`       | Formats the source with oxfmt                  |

### Customization

| What                              | Where                                    |
| :-------------------------------- | :--------------------------------------- |
| Site config (brand, nav, socials) | `src/content/website/{lang}/config.json` |
| Posts & notes                     | `src/content/post`, `src/content/note`   |
| Translations                      | `src/i18n/ui.ts`                         |
| Styles & tokens                   | `src/styles/global.css`                  |
| Expressive Code themes            | `ec.config.mjs`                          |
| OG image template                 | `templates/og.html`                      |
| Deployment base path              | `astro.config.mjs`                       |

### Author Identity & Structured Data

Set the optional `brand.author` in `src/content/website/{lang}/config.json` to attribute posts to a person — it drives the visible byline, `article:author`, and the JSON-LD `Person` (with `sameAs` merged from `author.sameAs` and `brand.socials`). Leave it unset and the brand itself is the author (an `Organization` in JSON-LD).

```json
"author": {
  "name": "Your Name",
  "url": "https://example.com/about",
  "sameAs": ["https://github.com/your-name"]
}
```

### Homepage Title & Intro

Set the optional `brand.slogan` in `src/content/website/{lang}/config.json` to show it as the homepage's visible intro line under the (screen-reader-only) brand heading and to title the homepage `slogan · brand.name` in search results and browser tabs:

```json
"slogan": "A short tagline for your site"
```

Keep the slogan brief — it has to survive title truncation. `brand.description` may be a full paragraph, so it is used only for the meta description and structured data, never rendered as page copy. Leave the slogan unset and the homepage has no intro line and its title is the brand name alone.

### Support Callout

Set the optional `brand.supportMe` in `src/content/website/{lang}/config.json` to show a support callout after every post — for example, asking readers to star the project behind the site, or linking a sponsor page. Each language's config carries its own link labels, so they localize with the rest of the site config:

```json
"supportMe": {
  "links": [
    { "name": "feel free to give a star on GitHub", "url": "https://github.com/riceball-tw/print" }
  ]
}
```

The message defaults to a translated "{name} is maintained daily with love and is free and open source. If you find the articles helpful, {links}. …" with the brand name and links filled in. Set `message` (plain text, `{name}` and `{links}` are replaced; without `{links}` the links are appended) to say it your own way, and add more entries to `links` for more than one way to support. Leave `supportMe` unset and no callout is shown.

### Languages

Print ships with English, 简体中文 and 繁體中文, but the language set is yours to change — routing, per-language RSS, hreflang and the sitemap all derive from one list. To add a language (say Japanese):

1. In `src/i18n/ui.ts`, add the language to `languages`, `languageTags` (its BCP 47 tag, used for `<html lang>` and hreflang) and `languageShortNames`, then add a UI dictionary next to `en`/`zhCn`/`zhTw` and register it in `ui`. Missing keys fall back to the default language, so a partial translation still builds.
2. Create `src/content/{post,note,website}/ja/` — copy `src/content/website/en/config.json` as the starting point for brand name, slogan and description.
3. Add the language's copy to the `copy` record in `src/pages/[lang]/about.astro` (TypeScript will point at it if you forget).

Removing a language is the same steps in reverse: delete its entries from `ui.ts`, its content folders, and its `about.astro` copy. Set `defaultLang` in `ui.ts` to whichever language should own the root redirect and `x-default` hreflang.

Translations are first-class content, not a requirement: a post that exists in only one language gets hreflang alternates only for the versions that actually exist.

### Writing Content

Content lives in `src/content/{post|note}/{lang}/{slug}/index.mdx`.

```mdx
---
isDraft: false
headline: "Your Post Title"
excerpt: "A short description."
category: "Category"
publishDate: 2026-01-01
---
```

Draft posts (`isDraft: true`, the default) are visible in development and excluded from production builds.

### Post Video

A post can carry a pre-rendered video version — for example a short explainer rendered once by your own pipeline and hosted on a CDN or object storage. Add the optional `video` frontmatter and the theme renders a compact video row under the article header that expands to a player on click (`preload="none"`, so nothing downloads until a reader presses play) and nests a `VideoObject` in the post's JSON-LD. The theme never renders video during a site build; how the file is produced is up to you.

```mdx
---
video:
  src: "https://media.example.com/posts/hello.mp4" # absolute URL or site-relative path
  poster: "https://media.example.com/posts/hello.jpg" # optional
  duration: 167 # optional, seconds
---
```

Leave `video` unset and the post renders exactly as before.

### Deployment

`.github/workflows/deploy.yml` supports two targets that run in parallel after the build:

| Target               | Setup                                                                                                 |
| :------------------- | :---------------------------------------------------------------------------------------------------- |
| **GitHub Pages**     | Set repo variable `PUBLIC_BASE_URL` to the repo name (e.g. `print`)                                   |
| **Cloudflare Pages** | Uncomment the `deploy-cloudflare` job; add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` secrets |

For a custom domain or Cloudflare, leave `PUBLIC_BASE_URL` empty or set it to the full URL.

### Open Graph Images

Every published `post` and `note` gets its own `1200×630` Open Graph image in CI using [riceball-tw/goog](https://github.com/riceball-tw/goog) without adding extra frontmatter fields:

1. **Build manifest** — When `GENERATE_OG=true`, `src/pages/og-images.json.ts` reads Astro's `post` and `note` collections and emits `dist/og-images.json` targeting `dist/og/<kind>--<lang>--<slug>.png`.
2. **HTML meta wiring** — `resolveOgImage` (`src/utils/og.ts`) sets `og:image` to `/og/<kind>--<lang>--<slug>.png` when `GENERATE_OG=true` (or when a pre-rendered PNG exists in `public/og/`), and falls back to `public/og.jpg` during normal local dev/builds.
3. **CI rendering** — `.github/workflows/deploy.yml` runs `riceball-tw/goog@v3.1.1` against `dist/og-images.json` and `templates/og.html`, then deletes `dist/og-images.json` before uploading `dist/`.

#### Customizing the Template

Edit `templates/og.html` (Go `text/template` syntax). Available variables:

| Variable           | Source                                                     |
| :----------------- | :--------------------------------------------------------- |
| `{{.headline}}`    | Post or note `headline`                                    |
| `{{.subHeadline}}` | Post `subHeadline` or `excerpt` (empty for notes)          |
| `{{.category}}`    | Post or note `category`                                    |
| `{{.date}}`        | `publishDate` (`YYYY-MM-DD`)                               |
| `{{.slug}}`        | Entry slug                                                 |
| `{{.site}}`        | `brand.name` from `src/content/website/{lang}/config.json` |

#### Previewing OG Images Locally

```sh
GENERATE_OG=true pnpm build
mkdir -p dist/og

# Render with Go:
go run github.com/riceball-tw/goog/cmd/goog@main \
  --config dist/og-images.json \
  --template templates/og.html \
  --workers 4

# Or render with the same Docker image used in CI:
# docker run --rm -v "$PWD:/work" -w /work ghcr.io/riceball-tw/goog:v3 \
#   --config dist/og-images.json --template templates/og.html --workers 4

pnpm preview
```

### Article Videos

Key posts can get a 2–4 minute explainer video, rendered once in CI from a
HTML scene folder (`video-scripts/zh-tw/<slug>/`) with Gemini TTS narration
and uploaded to R2; builds only embed the resulting URL. Run the manual
**Render Video** workflow with a post slug. Setup, secrets, quota notes, and
the render-once hash semantics are documented in
[docs/video-pipeline.md](docs/video-pipeline.md).

## Project Structure

```text
/
├── e2e/                 # Playwright end-to-end tests
├── public/              # static assets (favicon, images)
├── templates/           # OG image HTML template (goog)
├── src/
│   ├── components/      # Astro components
│   ├── content/         # posts, notes, and per-language site config (website/)
│   ├── i18n/            # translations
│   ├── layouts/         # page shell
│   ├── pages/           # routes
│   ├── styles/          # global.css
│   └── utils/           # pure helpers
├── astro.config.mjs
├── ec.config.mjs
├── playwright.config.ts
└── vitest.config.ts
```

## Sites Using Print

- [WebDong / 網頁東東](https://www.webdong.dev/zh-tw/) — the author's multilingual blog, migrated onto Print

Running Print on your site? Open a PR to add it here.

## License

MIT

---

If Print saves you time, a ⭐ on this repo helps other writers find it.
