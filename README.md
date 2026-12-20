# Print

> A minimal, TUI-inspired blog theme powered by Astro v7 - [demo](https://riceball-tw.github.io/print/en/)

![test](./public/demo.jpg)

## Features

- **TUI aesthetic** — blinking cursor, `[bracketed]` nav items, monospace metadata, hairline rules, light & dark themes
- **[Mermaid diagrams](https://riceball-tw.github.io/print/en/posts/mermaid-gallery/)** — 30+ diagram types (flowchart, sequence, C4, Wardley map, Gantt, git graph…) rendered to **static SVG at build time** via [Pele](https://pele.run/), themed with the same CSS variables as the rest of the page — zero client-side JavaScript
- **[Expressive Code](https://riceball-tw.github.io/print/en/posts/expressive-code-demo/)** — syntax highlighting, editor & terminal frames, line markers, word highlighting, and a copy button on every code block, themed by the site's light/dark toggle
- **Built-in i18n** — English, 简体中文, 繁體中文 out of the box
- **Two content types** — long-form `post`s and feed-style `note`s, each with its own index, detail page, and category pages
- **Per-post & note OG images** — social cards (`1200×630`) generated in CI via [goog](https://github.com/riceball-tw/goog) from a customizable HTML template (`templates/og.html`), falling back to `public/og.jpg` locally
- **Sitemap** — generated sitemap with per-entry `lastmod` from content frontmatter (`lastModifiedDate` or `publishDate`) and hreflang alternates for translations that actually exist
- **llms.txt** — a generated `/llms.txt` Markdown index (site identity, key pages, recent posts/notes per language) for AI systems, following [llmstxt.org](https://llmstxt.org)
- **RSS feeds** — `/rss.xml` (default language) plus per-language `/{lang}/rss.xml`, autodiscovered in `<head>` and linked in the footer; generated from the post/note collections with drafts excluded
- **Structured data** — Schema.org JSON-LD on every page (`WebSite`/`Blog` on listings, `BlogPosting` on articles) with optional config-driven author identity
- **Deploy anywhere** — [GitHub Pages](https://pages.github.com/) or [Cloudflare Pages](https://pages.cloudflare.com/), configured in one workflow

## Getting Started

```sh
git clone https://github.com/riceball-tw/print.git .
pnpm install
pnpm run dev        # http://localhost:4321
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

| What                                     | Where                                    |
| :--------------------------------------- | :--------------------------------------- |
| Site config (brand, nav, socials)        | `src/content/website/{lang}/config.json` |
| Posts & notes                            | `src/content/post`, `src/content/note`   |
| Translations                             | `src/i18n/ui.ts`                         |
| Styles & tokens                          | `src/styles/global.css`                  |
| Expressive Code themes                   | `ec.config.mjs`                          |
| OG image template                        | `templates/og.html`                      |
| Deployment base path                     | `astro.config.mjs`                       |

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

## License

MIT
