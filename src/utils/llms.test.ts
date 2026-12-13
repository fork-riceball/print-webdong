import { describe, expect, it } from "vitest";
import { buildLlmsTxt } from "@/utils/llms";

const language = {
  name: "English",
  languageTag: "en",
  siteName: "Print",
  description: "A minimal blog",
  homeUrl: "https://example.com/en/",
  postsUrl: "https://example.com/en/posts/",
  notesUrl: "https://example.com/en/notes/",
  aboutUrl: "https://example.com/en/about/",
  rssUrl: "https://example.com/en/rss.xml",
  categories: [
    { title: "Astro", url: "https://example.com/en/posts/categories/astro/", excerpt: "12 posts" },
  ],
  posts: [
    {
      title: "Hello [World]",
      url: "https://example.com/en/posts/hello/",
      excerpt: "A greeting\n  with   spaces",
    },
  ],
  notes: [{ title: "Quick note", url: "https://example.com/en/notes/quick/" }],
};

describe("buildLlmsTxt", () => {
  it("names the document after the first language and lists key pages", () => {
    const txt = buildLlmsTxt({
      languages: [language],
      sitemapUrl: "https://example.com/sitemap-index.xml",
    });

    expect(txt.startsWith("# Print\n\n> A minimal blog\n")).toBe(true);
    expect(txt).toContain("## English (en)");
    expect(txt).toContain("- [Print](https://example.com/en/): A minimal blog");
    expect(txt).toContain("- [Posts](https://example.com/en/posts/)");
    expect(txt).toContain("- [RSS](https://example.com/en/rss.xml)");
    expect(txt).toContain("- [Sitemap](https://example.com/sitemap-index.xml)");
  });

  it("lists recent entries with escaped titles and one-line excerpts", () => {
    const txt = buildLlmsTxt({
      languages: [language],
      sitemapUrl: "https://example.com/sitemap-index.xml",
    });

    expect(txt).toContain("### Categories");
    expect(txt).toContain(
      "- [Astro](https://example.com/en/posts/categories/astro/): 12 posts",
    );
    expect(txt).toContain("### Recent posts");
    expect(txt).toContain(
      "- [Hello \\[World\\]](https://example.com/en/posts/hello/): A greeting with spaces",
    );
    expect(txt).toContain("### Recent notes");
    expect(txt).toContain("- [Quick note](https://example.com/en/notes/quick/)");
  });

  it("uses the slogan as home summary and lists the author when configured", () => {
    const txt = buildLlmsTxt({
      languages: [
        {
          ...language,
          slogan: "Short and sweet",
          author: { name: "Ada", url: "https://example.com/about/" },
        },
      ],
      sitemapUrl: "https://example.com/sitemap-index.xml",
    });

    expect(txt).toContain("- [Print](https://example.com/en/): Short and sweet");
    expect(txt).toContain("- [Author: Ada](https://example.com/about/)");
  });

  it("omits empty recent sections", () => {
    const txt = buildLlmsTxt({
      languages: [{ ...language, categories: [], posts: [], notes: [] }],
      sitemapUrl: "https://example.com/sitemap-index.xml",
    });

    expect(txt).not.toContain("### Recent");
  });
});
