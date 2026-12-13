import { describe, expect, it } from "vitest";
import { buildRssFeed, escapeXml, toRfc822 } from "@/utils/rss";

const feed = {
  title: "Print & Co",
  description: "A <minimal> blog",
  language: "en",
  homeUrl: "https://example.com/en/",
  feedUrl: "https://example.com/en/rss.xml",
  items: [
    {
      title: 'Tom & "Jerry" <notes>',
      link: "https://example.com/en/posts/tom-and-jerry/",
      description: "It's a post > others",
      pubDate: new Date("2026-01-02T03:04:05Z"),
      category: "Engineering",
    },
    {
      title: "Older",
      link: "https://example.com/en/notes/older/",
      description: "An older note",
      pubDate: new Date("2025-12-31T00:00:00Z"),
    },
  ],
};

describe("escapeXml", () => {
  it("escapes the five XML entities", () => {
    expect(escapeXml(`&<>"'`)).toBe("&amp;&lt;&gt;&quot;&apos;");
  });
});

describe("toRfc822", () => {
  it("formats dates in UTC", () => {
    expect(toRfc822(new Date("2026-01-02T03:04:05Z"))).toBe("Fri, 02 Jan 2026 03:04:05 GMT");
  });
});

describe("buildRssFeed", () => {
  it("renders a channel with escaped metadata and an atom self link", () => {
    const xml = buildRssFeed(feed);

    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml).toContain("<title>Print &amp; Co</title>");
    expect(xml).toContain("<description>A &lt;minimal&gt; blog</description>");
    expect(xml).toContain("<language>en</language>");
    expect(xml).toContain(
      '<atom:link href="https://example.com/en/rss.xml" rel="self" type="application/rss+xml" />',
    );
    // lastBuildDate defaults to the newest item date.
    expect(xml).toContain("<lastBuildDate>Fri, 02 Jan 2026 03:04:05 GMT</lastBuildDate>");
  });

  it("renders items with permalink guid, RFC-822 date, and category", () => {
    const xml = buildRssFeed(feed);

    expect(xml).toContain("<title>Tom &amp; &quot;Jerry&quot; &lt;notes&gt;</title>");
    expect(xml).toContain(
      '<guid isPermaLink="true">https://example.com/en/posts/tom-and-jerry/</guid>',
    );
    expect(xml).toContain("<pubDate>Fri, 02 Jan 2026 03:04:05 GMT</pubDate>");
    expect(xml).toContain("<description>It&apos;s a post &gt; others</description>");
    expect(xml).toContain("<category>Engineering</category>");
    // The note without a category omits the element entirely.
    expect(xml.match(/<category>/g)).toHaveLength(1);
    expect(xml.match(/<item>/g)).toHaveLength(2);
  });

  it("renders an empty channel without items", () => {
    const xml = buildRssFeed({
      ...feed,
      items: [],
      lastBuildDate: new Date("2026-01-01T00:00:00Z"),
    });

    expect(xml).not.toContain("<item>");
    expect(xml).toContain("<lastBuildDate>Thu, 01 Jan 2026 00:00:00 GMT</lastBuildDate>");
    expect(xml.endsWith("</rss>\n")).toBe(true);
  });
});
