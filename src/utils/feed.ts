import { defaultLang, languages, languageTags, type LanguageKey } from "@/i18n/ui";
import { getSlugFromId } from "@/i18n/utils";
import { absoluteUrl } from "@/utils/base";
import { buildExcerpt } from "@/utils/excerpt";
import { notesByLang } from "@/utils/notes";
import { postsByLang } from "@/utils/posts";
import { buildRssFeed, type RssItem } from "@/utils/rss";
import { getSiteConfig } from "@/utils/siteConfig";

/**
 * Assemble RSS feeds from the content collections.
 *
 * Drafts are always excluded — a feed is a publication channel, so unlike the
 * dev site it must never leak an unpublished post. `origin` is the configured
 * site, or the request URL when no site is set (development), so item links
 * are always absolute.
 */

const languageOrder = Object.keys(languages) as LanguageKey[];

function postItemsForLang(lang: LanguageKey, origin: URL): RssItem[] {
  return postsByLang(lang)
    .filter((post) => !post.data.isDraft)
    .map((post) => ({
      title: post.data.headline,
      link: absoluteUrl(`/${lang}/posts/${getSlugFromId(post.id)}/`, origin),
      description: post.data.excerpt,
      pubDate: post.data.publishDate,
      category: post.data.category,
    }));
}

function noteItemsForLang(lang: LanguageKey, origin: URL): RssItem[] {
  return notesByLang(lang).map((note) => ({
    title: note.data.headline,
    link: absoluteUrl(`/${lang}/notes/${getSlugFromId(note.id)}/`, origin),
    description: buildExcerpt(note.body, note.data.headline),
    pubDate: note.data.publishDate,
    category: note.data.category,
  }));
}

/**
 * Newest first. Same-date items keep language order (the order languages are
 * declared in `src/i18n/ui.ts`), so translations of one post group together
 * in a stable order instead of shuffling between builds.
 */
function sortItems(entries: { item: RssItem; lang: LanguageKey }[]): RssItem[] {
  return entries
    .sort(
      (a, b) =>
        b.item.pubDate.getTime() - a.item.pubDate.getTime() ||
        languageOrder.indexOf(a.lang) - languageOrder.indexOf(b.lang),
    )
    .map(({ item }) => item);
}

const acrossLanguages = (
  itemsForLang: (lang: LanguageKey, origin: URL) => RssItem[],
  origin: URL,
) => languageOrder.flatMap((lang) => itemsForLang(lang, origin).map((item) => ({ item, lang })));

/** One language's feed, served at `/{lang}/rss.xml`: posts and notes by date. */
export async function buildLanguageRssFeed(
  lang: LanguageKey,
  origin: URL,
  feedPath: string,
): Promise<string> {
  const { brand } = await getSiteConfig(lang);
  const items = [...postItemsForLang(lang, origin), ...noteItemsForLang(lang, origin)];

  return buildRssFeed({
    title: brand.name,
    description: brand.description,
    language: languageTags[lang],
    homeUrl: absoluteUrl(`/${lang}/`, origin),
    feedUrl: absoluteUrl(feedPath, origin),
    items: sortItems(items.map((item) => ({ item, lang }))),
  });
}

/**
 * The root `/rss.xml` feed: every language interleaved newest first.
 *
 * This is the conventional feed URL external tools already point at (feed
 * readers, profile-README updaters), so it carries the whole site rather
 * than silently narrowing to the default language; subscribers who want a
 * single language use `/{lang}/rss.xml`. Posts come before notes — each
 * block newest first — so the head of the feed is always the latest
 * articles, never pushed down by a short note. Channel metadata comes from
 * the default language's config, and the channel link is the site root.
 */
export async function buildSiteRssFeed(origin: URL): Promise<string> {
  const { brand } = await getSiteConfig(defaultLang);

  return buildRssFeed({
    title: brand.name,
    description: brand.description,
    language: languageTags[defaultLang],
    homeUrl: absoluteUrl("/", origin),
    feedUrl: absoluteUrl("/rss.xml", origin),
    items: [
      ...sortItems(acrossLanguages(postItemsForLang, origin)),
      ...sortItems(acrossLanguages(noteItemsForLang, origin)),
    ],
  });
}

export const rssResponse = (xml: string): Response =>
  new Response(xml, { headers: { "Content-Type": "application/rss+xml; charset=utf-8" } });
