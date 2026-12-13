import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { slugify } from "./slug.ts";

/**
 * Per-entry `lastmod` dates for the sitemap, read from content frontmatter.
 *
 * `@astrojs/sitemap` only knows the routes it generated, so `astro.config.mjs`
 * imports this scan and feeds the result to the integration's `serialize`
 * hook. It runs at config load in Node only — never import it from a page or
 * component. Draft posts are skipped because they never get a detail page.
 */

export type ContentKind = "post" | "note";

/** Normalize a frontmatter date value to an ISO timestamp, if parseable. */
export function normalizeContentDate(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const value = raw.trim().replace(/^["']|["']$/g, "");
  if (!value) return undefined;
  // Date-only frontmatter (`2026-01-02`) is a UTC calendar day, matching how
  // the theme renders publish dates.
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00.000Z` : value;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

export interface ContentFrontmatterDates {
  publishDate?: string;
  lastModifiedDate?: string;
  isDraft: boolean;
  category?: string;
}

/** Read the date/draft fields this scan needs out of a Markdown frontmatter block. */
export function parseContentFrontmatter(content: string): ContentFrontmatterDates {
  const block = content.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1];
  if (!block) return { isDraft: false };

  const field = (name: string) => block.match(new RegExp(`^${name}:\\s*(.+?)\\s*$`, "m"))?.[1];

  return {
    publishDate: normalizeContentDate(field("publishDate")),
    lastModifiedDate: normalizeContentDate(field("lastModifiedDate")),
    isDraft: field("isDraft") === "true",
    category: field("category")?.replace(/^["']|["']$/g, ""),
  };
}

/**
 * The site-relative URL path for a content file, from its path relative to
 * `src/content/{post|note}` (e.g. `en/hello-world/index.mdx` becomes
 * `/en/posts/hello-world/`). Returns undefined for files that are not
 * language-scoped entries.
 */
export function contentFileUrlPath(kind: ContentKind, relativePath: string): string | undefined {
  const segments = relativePath.split(sep).filter(Boolean);
  const file = segments.pop();
  if (!file || !/\.(md|mdx)$/.test(file)) return undefined;

  // `hello-world/index.mdx` and a flat `hello-world.mdx` are the same entry.
  const slugSegments =
    file.replace(/\.(md|mdx)$/, "") === "index"
      ? segments
      : [...segments, file.replace(/\.(md|mdx)$/, "")];
  const [lang, ...slug] = slugSegments;
  if (!lang || slug.length === 0) return undefined;

  return `/${lang}/${kind === "post" ? "posts" : "notes"}/${slug.join("/")}/`;
}

const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? walk(path) : [path];
  });

export interface ContentIndex {
  /** Site-relative post/note URL path -> `lastmod` timestamp. */
  lastmod: Map<string, string>;
  /** Every generated post/note detail path, for translation checks. */
  paths: Set<string>;
  /** Every generated category path, for translation checks. */
  categoryPaths: Set<string>;
}

/**
 * Scan the content collections once: `lastmod` per entry
 * (`lastModifiedDate` when set, otherwise `publishDate`) plus the set of
 * detail/category paths that actually exist per language.
 */
export function collectContentIndex(rootDir: string = process.cwd()): ContentIndex {
  const index: ContentIndex = {
    lastmod: new Map(),
    paths: new Set(),
    categoryPaths: new Set(),
  };

  for (const kind of ["post", "note"] as const) {
    const base = join(rootDir, "src", "content", kind);
    if (!existsSync(base)) continue;

    for (const file of walk(base)) {
      const urlPath = contentFileUrlPath(kind, relative(base, file));
      if (!urlPath) continue;

      const { publishDate, lastModifiedDate, isDraft, category } = parseContentFrontmatter(
        readFileSync(file, "utf8"),
      );
      if (kind === "post" && isDraft) continue;

      index.paths.add(urlPath);
      const date = lastModifiedDate ?? publishDate;
      if (date) index.lastmod.set(urlPath, date);
      if (category) {
        const lang = urlPath.split("/")[1];
        index.categoryPaths.add(
          `/${lang}/${kind === "post" ? "posts" : "notes"}/categories/${slugify(category)}/`,
        );
      }
    }
  }

  return index;
}

export interface SitemapAlternate {
  lang: string;
  url: string;
}

/**
 * Hreflang alternates for one sitemap entry. Unlike the sitemap
 * integration's built-in i18n (a blind locale-prefix swap), an alternate is
 * only emitted when that translation actually exists: posts/notes are
 * translated per entry, so prefix-swapping would advertise 404s. Static
 * routes exist in every language. `locales` maps URL locale segment to
 * BCP 47 tag; `origin` is the site origin including any base path.
 */
export function buildSitemapAlternates(
  urlPath: string,
  origin: string,
  locales: Record<string, string>,
  defaultLocale: string,
  index: ContentIndex,
): SitemapAlternate[] {
  const segments = urlPath.split("/").filter(Boolean);
  const [lang, section, ...rest] = segments;
  if (!lang || !(lang in locales)) return [];

  const existsIn = (locale: string): boolean => {
    if (section === "posts" || section === "notes") {
      if (rest.length === 0) return true;
      const candidate = `/${locale}/${section}/${rest.join("/")}/`;
      return rest[0] === "categories" ? index.categoryPaths.has(candidate) : index.paths.has(candidate);
    }
    return true;
  };

  const alternates: SitemapAlternate[] = [];
  for (const [locale, tag] of Object.entries(locales)) {
    if (!existsIn(locale)) continue;
    const path = `/${[locale, section, ...rest].filter(Boolean).join("/")}/`;
    alternates.push({ lang: tag, url: `${origin}${path}` });
    if (locale === defaultLocale) {
      alternates.push({ lang: "x-default", url: `${origin}${path}` });
    }
  }
  // A lone self-reference (plus its x-default twin) carries no information.
  const localeCount = alternates.filter((a) => a.lang !== "x-default").length;
  return localeCount > 1 ? alternates : [];
}
