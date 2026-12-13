// @ts-check
import { defineConfig } from "astro/config";
import mdx from "@astrojs/mdx";
import astroExpressiveCode from "astro-expressive-code";
import { satteri } from "@astrojs/markdown-satteri";
import tailwindcss from "@tailwindcss/vite";
import sitemap from "@astrojs/sitemap";
import { resolveBase } from "./src/utils/base.ts";
import { defaultLang, languageTags } from "./src/i18n/ui.ts";
import { buildSitemapAlternates, collectContentIndex } from "./src/utils/sitemap.ts";
import mermaid from "./src/plugins/mermaid.ts";

// The deployment sub-path, e.g. `/print/` for https://<owner>.github.io/print/.
// Unset locally, so development and the test suites run from the root.
const base = resolveBase(process.env.PUBLIC_BASE_URL);

/**
 * The absolute deployment URL the sitemap integration requires.
 *
 * `PUBLIC_SITE_URL` (set by the deploy workflow) provides it. A full
 * deployment-URL `PUBLIC_BASE_URL` (a custom domain) also works. When neither
 * carries a URL the build succeeds and sitemap generation is skipped.
 * @param {string | undefined} url
 * @returns {string | undefined}
 */
function resolveSite(url) {
  return typeof url === "string" && /^[a-z][a-z0-9+.-]*:\/\//i.test(url) ? url : undefined;
}
const site = resolveSite(process.env.PUBLIC_SITE_URL) ?? resolveSite(process.env.PUBLIC_BASE_URL);

// Content scan for sitemap lastmod/alternates; runs once at config load.
const contentIndex = collectContentIndex();

// https://astro.build/config
export default defineConfig({
  base,
  site,
  markdown: {
    // MDX inherits this processor, so the mermaid plugin covers every entry.
    processor: satteri({ mdastPlugins: [mermaid] }),
  },
  integrations: [
    // Must come before `mdx()` so MDX pages pick up the code block rendering.
    // Syntax highlighting and annotations for every fenced code block in
    // Markdown/MDX. The processor above is Sätteri, which Expressive Code
    // detects and extends directly, so no remark/rehype wiring is needed.
    // Styling and theme options live in the auto-detected `ec.config.mjs` at
    // the project root; Expressive Code imports it during `astro:config:setup`,
    // so there is nothing to import here.
    astroExpressiveCode(),
    mdx(),
    // Generates `sitemap-index.xml` and `sitemap-0.xml` at build time from the
    // statically-generated routes. Requires `site` above. Exclude the bare
    // root redirect (`/` or `{base}`) so crawlers only index `/{lang}/`.
    sitemap({
      filter: (page) => new URL(page).pathname !== base,
      // Per-entry lastmod from content frontmatter, plus hreflang alternates
      // for translations that actually exist (the integration's built-in
      // i18n would blindly swap locale prefixes and advertise 404s for
      // untranslated posts).
      serialize: (item) => {
        const url = new URL(item.url);
        const path = base !== "/" && url.pathname.startsWith(base)
          ? `/${url.pathname.slice(base.length)}`
          : url.pathname;
        const lastmod = contentIndex.lastmod.get(path);
        if (lastmod) item.lastmod = lastmod;
        const links = buildSitemapAlternates(
          path,
          `${url.origin}${base === "/" ? "" : base.replace(/\/$/, "")}`,
          languageTags,
          defaultLang,
          contentIndex,
        );
        if (links.length > 0) item.links = links;
        return item;
      },
    }),
  ],
  vite: {
    plugins: [tailwindcss()],
  },
});
