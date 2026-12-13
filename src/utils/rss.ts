/**
 * Minimal RSS 2.0 feed builder.
 *
 * Hand-rolled instead of pulling in a feed dependency: a blog feed only needs
 * a channel plus title/link/date/description items, and keeping the builder
 * pure makes the XML escaping easy to unit-test.
 */

export interface RssItem {
  title: string;
  /** Absolute URL of the entry; also used as the permalink guid. */
  link: string;
  description: string;
  pubDate: Date;
  category?: string;
}

export interface RssFeed {
  title: string;
  description: string;
  /** BCP 47 language tag for the channel, e.g. `en` or `zh-Hant-TW`. */
  language: string;
  /** Absolute URL of the language home page the channel points at. */
  homeUrl: string;
  /** Absolute URL of this feed itself, for the atom self link. */
  feedUrl: string;
  items: RssItem[];
  /** Defaults to the newest item date, or now for an empty feed. */
  lastBuildDate?: Date;
}

/** Escape text for XML element content and attribute values. */
export function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

/** RFC-822 date, as RSS `pubDate`/`lastBuildDate` require. */
export const toRfc822 = (date: Date): string => date.toUTCString();

export function buildRssFeed(feed: RssFeed): string {
  const lastBuildDate =
    feed.lastBuildDate ??
    feed.items.reduce<Date | undefined>(
      (newest, item) => (!newest || item.pubDate > newest ? item.pubDate : newest),
      undefined,
    ) ??
    new Date();

  const items = feed.items
    .map((item) =>
      [
        "    <item>",
        `      <title>${escapeXml(item.title)}</title>`,
        `      <link>${escapeXml(item.link)}</link>`,
        `      <guid isPermaLink="true">${escapeXml(item.link)}</guid>`,
        `      <pubDate>${toRfc822(item.pubDate)}</pubDate>`,
        `      <description>${escapeXml(item.description)}</description>`,
        ...(item.category ? [`      <category>${escapeXml(item.category)}</category>`] : []),
        "    </item>",
      ].join("\n"),
    )
    .join("\n");

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    "  <channel>",
    `    <title>${escapeXml(feed.title)}</title>`,
    `    <link>${escapeXml(feed.homeUrl)}</link>`,
    `    <description>${escapeXml(feed.description)}</description>`,
    `    <language>${escapeXml(feed.language)}</language>`,
    `    <atom:link href="${escapeXml(feed.feedUrl)}" rel="self" type="application/rss+xml" />`,
    `    <lastBuildDate>${toRfc822(lastBuildDate)}</lastBuildDate>`,
    ...(items ? [items] : []),
    "  </channel>",
    "</rss>",
    "",
  ].join("\n");
}
