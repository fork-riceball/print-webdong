/**
 * Builder for `/llms.txt` (https://llmstxt.org): a Markdown index that gives
 * AI systems the site's identity, key pages, and recent entries per language
 * without making them crawl the whole archive.
 *
 * Pure and config-driven — every string comes from the site config or the
 * content collections assembled by the endpoint.
 */

export interface LlmsEntry {
  title: string;
  url: string;
  excerpt?: string;
}

export interface LlmsLanguage {
  /** Human-readable language name, e.g. `English`. */
  name: string;
  /** BCP 47 language tag, e.g. `en` or `zh-Hant-TW`. */
  languageTag: string;
  siteName: string;
  /** Short tagline, when configured; used as the home link's summary. */
  slogan?: string;
  description: string;
  /** Site author, when configured. */
  author?: { name: string; url?: string };
  homeUrl: string;
  postsUrl: string;
  notesUrl: string;
  aboutUrl: string;
  rssUrl: string;
  /** Category index entries; excerpt carries the post count when known. */
  categories: LlmsEntry[];
  posts: LlmsEntry[];
  notes: LlmsEntry[];
}

export interface LlmsInput {
  /** Languages in display order; the first one names the document. */
  languages: LlmsLanguage[];
  sitemapUrl: string;
}

/** Collapse whitespace and escape Markdown link-text brackets. */
const linkText = (value: string): string =>
  value.replace(/\s+/g, " ").trim().replaceAll("[", "\\[").replaceAll("]", "\\]");

const oneLine = (value: string): string => value.replace(/\s+/g, " ").trim();

const entryLine = (entry: LlmsEntry): string =>
  entry.excerpt
    ? `- [${linkText(entry.title)}](${entry.url}): ${oneLine(entry.excerpt)}`
    : `- [${linkText(entry.title)}](${entry.url})`;

export function buildLlmsTxt(input: LlmsInput): string {
  const [first] = input.languages;
  const lines: string[] = [];

  if (first) {
    lines.push(`# ${oneLine(first.siteName)}`, "", `> ${oneLine(first.description)}`, "");
  }

  for (const language of input.languages) {
    lines.push(
      `## ${language.name} (${language.languageTag})`,
      "",
      `> ${oneLine(language.description)}`,
      "",
      `- [${linkText(language.siteName)}](${language.homeUrl}): ${oneLine(language.slogan ?? language.description)}`,
      `- [Posts](${language.postsUrl})`,
      `- [Notes](${language.notesUrl})`,
      `- [About](${language.aboutUrl})`,
      `- [RSS](${language.rssUrl})`,
    );
    if (language.author) {
      lines.push(
        language.author.url
          ? `- [Author: ${linkText(language.author.name)}](${language.author.url})`
          : `- Author: ${oneLine(language.author.name)}`,
      );
    }
    lines.push("");

    if (language.categories.length > 0) {
      lines.push("### Categories", "", ...language.categories.map(entryLine), "");
    }
    if (language.posts.length > 0) {
      lines.push("### Recent posts", "", ...language.posts.map(entryLine), "");
    }
    if (language.notes.length > 0) {
      lines.push("### Recent notes", "", ...language.notes.map(entryLine), "");
    }
  }

  lines.push("## Sitemap", "", `- [Sitemap](${input.sitemapUrl})`, "");
  return lines.join("\n");
}
