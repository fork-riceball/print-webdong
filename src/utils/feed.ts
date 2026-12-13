import { languageTags, type LanguageKey } from "@/i18n/ui";
import { getSlugFromId } from "@/i18n/utils";
import { absoluteUrl } from "@/utils/base";
import { buildExcerpt } from "@/utils/excerpt";
import { notesByLang } from "@/utils/notes";
import { postsByLang } from "@/utils/posts";
import { buildRssFeed, type RssItem } from "@/utils/rss";
import { getSiteConfig } from "@/utils/siteConfig";

/**
 * Assemble one language's RSS feed from the content collections.
 *
 * Drafts are always excluded — a feed is a publication channel, so unlike the
 * dev site it must never leak an unpublished post. `origin` is the configured
 * site, or the request URL when no site is set (development), so item links
 * are always absolute.
 */
export async function buildLanguageRssFeed(
  lang: LanguageKey,
  origin: URL,
  feedPath: string,
): Promise<string> {
  const { brand } = await getSiteConfig(lang);

  const postItems: RssItem[] = postsByLang(lang)
    .filter((post) => !post.data.isDraft)
    .map((post) => ({
      title: post.data.headline,
      link: absoluteUrl(`/${lang}/posts/${getSlugFromId(post.id)}/`, origin),
      description: post.data.excerpt,
      pubDate: post.data.publishDate,
      category: post.data.category,
    }));

  const noteItems: RssItem[] = notesByLang(lang).map((note) => ({
    title: note.data.headline,
    link: absoluteUrl(`/${lang}/notes/${getSlugFromId(note.id)}/`, origin),
    description: buildExcerpt(note.body, note.data.headline),
    pubDate: note.data.publishDate,
    category: note.data.category,
  }));

  const items = [...postItems, ...noteItems].sort(
    (a, b) => b.pubDate.getTime() - a.pubDate.getTime(),
  );

  return buildRssFeed({
    title: brand.name,
    description: brand.description,
    language: languageTags[lang],
    homeUrl: absoluteUrl(`/${lang}/`, origin),
    feedUrl: absoluteUrl(feedPath, origin),
    items,
  });
}

export const rssResponse = (xml: string): Response =>
  new Response(xml, { headers: { "Content-Type": "application/rss+xml; charset=utf-8" } });
