import { describe, expect, it } from "vitest";
import { buildStructuredData, serializeJsonLd } from "@/utils/structuredData";

const base = {
  siteName: "Print",
  siteDescription: "A minimal blog",
  siteUrl: "https://example.com/en/",
  pageUrl: "https://example.com/en/posts/hello/",
  title: "Hello",
  description: "A greeting",
  languageTag: "en",
  socialUrls: ["https://github.com/example"],
};

describe("buildStructuredData", () => {
  it("builds a WebSite with a Blog mainEntity for non-article pages", () => {
    const data = buildStructuredData({ ...base, type: "website" }) as any;

    expect(data["@context"]).toBe("https://schema.org");
    expect(data["@type"]).toBe("WebSite");
    expect(data.name).toBe("Print");
    expect(data.url).toBe("https://example.com/en/");
    expect(data.inLanguage).toBe("en");
    expect(data.mainEntity["@type"]).toBe("Blog");
    expect(data.mainEntity.url).toBe("https://example.com/en/");
  });

  it("falls back to the brand as an Organization author", () => {
    const data = buildStructuredData({ ...base, type: "website" }) as any;

    expect(data.author).toEqual({
      "@type": "Organization",
      name: "Print",
      url: "https://example.com/en/",
      sameAs: ["https://github.com/example"],
    });
    expect(data.publisher["@type"]).toBe("Organization");
  });

  it("builds a BlogPosting with dates, section, and canonical page", () => {
    const data = buildStructuredData({
      ...base,
      type: "article",
      imageUrl: "https://example.com/og.jpg",
      publishedTime: new Date("2026-01-02T00:00:00Z"),
      section: "Engineering",
    }) as any;

    expect(data["@type"]).toBe("BlogPosting");
    expect(data.headline).toBe("Hello");
    expect(data.datePublished).toBe("2026-01-02T00:00:00.000Z");
    // dateModified falls back to the publish date.
    expect(data.dateModified).toBe("2026-01-02T00:00:00.000Z");
    expect(data.articleSection).toBe("Engineering");
    expect(data.image).toBe("https://example.com/og.jpg");
    expect(data.mainEntityOfPage).toEqual({
      "@type": "WebPage",
      "@id": "https://example.com/en/posts/hello/",
    });
    expect(data.isPartOf["@type"]).toBe("Blog");
  });

  it("prefers an explicit modified date and omits an absent section", () => {
    const data = buildStructuredData({
      ...base,
      type: "article",
      publishedTime: new Date("2026-01-02T00:00:00Z"),
      modifiedTime: new Date("2026-02-03T00:00:00Z"),
    }) as any;

    expect(data.dateModified).toBe("2026-02-03T00:00:00.000Z");
    expect(data).not.toHaveProperty("articleSection");
  });

  it("nests a VideoObject in the BlogPosting when a video is set", () => {
    const data = buildStructuredData({
      ...base,
      type: "article",
      publishedTime: new Date("2026-01-02T00:00:00Z"),
      video: {
        src: "https://media.example.test/hello.mp4",
        poster: "https://media.example.test/hello.jpg",
        duration: 167,
      },
    }) as any;

    expect(data.video).toEqual({
      "@type": "VideoObject",
      name: "Hello",
      description: "A greeting",
      contentUrl: "https://media.example.test/hello.mp4",
      thumbnailUrl: "https://media.example.test/hello.jpg",
      uploadDate: "2026-01-02T00:00:00.000Z",
      duration: "PT2M47S",
      inLanguage: "en",
    });
  });

  it("omits the VideoObject and its optional fields when unset", () => {
    const without = buildStructuredData({ ...base, type: "article" }) as any;
    expect(without).not.toHaveProperty("video");

    const minimal = buildStructuredData({
      ...base,
      type: "article",
      video: { src: "https://media.example.test/hello.mp4", duration: 3725 },
    }) as any;
    expect(minimal.video.duration).toBe("PT1H2M5S");
    expect(minimal.video).not.toHaveProperty("thumbnailUrl");
    expect(minimal.video).not.toHaveProperty("uploadDate");
  });

  it("emits a Person author with deduped sameAs when configured", () => {
    const data = buildStructuredData({
      ...base,
      type: "article",
      author: {
        name: "Ada",
        url: "https://example.com/about",
        sameAs: ["https://github.com/example", "https://example.social/@ada"],
      },
    }) as any;

    expect(data.author).toEqual({
      "@type": "Person",
      name: "Ada",
      url: "https://example.com/about",
      sameAs: ["https://github.com/example", "https://example.social/@ada"],
    });
  });
});

describe("serializeJsonLd", () => {
  it("escapes < so headlines cannot close the script element", () => {
    const json = serializeJsonLd({ headline: "</script><script>alert(1)</script>" });

    expect(json).not.toContain("</script>");
    expect(json).toContain("\\u003c/script>");
    expect(JSON.parse(json).headline).toBe("</script><script>alert(1)</script>");
  });
});
