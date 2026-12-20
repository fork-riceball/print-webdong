import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { describe, expect, it } from "vitest";
import HeadSeo, { type Props } from "@/components/HeadSeo.astro";
import enSiteConfig from "@/content/website/en/config.json";

const renderHeadSeo = async (props: Props, url = "http://localhost:4321/en/posts/") => {
  const container = await AstroContainer.create();
  return container.renderToString(HeadSeo, {
    props,
    request: new Request(url),
  });
};

const defaultProps: Props = {
  title: "Posts",
  description: "A list of posts.",
  siteName: "Print",
  siteDescription: "A minimal Astro site.",
};

describe("HeadSeo", () => {
  it("formats title with site name when not identical", async () => {
    const html = await renderHeadSeo(defaultProps);
    expect(html).toContain("<title>Posts · Print</title>");
    expect(html).toContain('<meta property="og:title" content="Posts · Print"');
    expect(html).toContain('<meta name="twitter:title" content="Posts · Print"');
  });

  it("keeps title unchanged when it matches site name", async () => {
    const html = await renderHeadSeo(
      { ...defaultProps, title: "Print" },
      "http://localhost:4321/en/",
    );
    expect(html).toContain("<title>Print</title>");
    expect(html).toContain('<meta property="og:title" content="Print"');
  });

  it("defaults siteName and description from site config if not provided", async () => {
    const html = await renderHeadSeo({
      title: "About",
    });
    expect(html).toContain(`<title>About · ${enSiteConfig.brand.name}</title>`);
    expect(html).toContain(`<meta property="og:site_name" content="${enSiteConfig.brand.name}"`);
    // Description should fall back to the site config value, not be empty
    expect(html).toContain(`<meta name="description" content="${enSiteConfig.brand.description}"`);
  });

  it("renders mobile-optimized viewport and theme colors", async () => {
    const html = await renderHeadSeo(defaultProps);
    expect(html).toContain(
      '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"',
    );
    expect(html).toContain(
      '<meta name="theme-color" media="(prefers-color-scheme: light)" content="#f7f6f2"',
    );
    expect(html).toContain(
      '<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#161615"',
    );
  });

  it("renders canonical URL and sitemap links", async () => {
    const html = await renderHeadSeo(defaultProps);
    expect(html).toContain('<link rel="canonical" href="http://localhost:4321/en/posts/"');
    expect(html).toContain('<link rel="sitemap" href="/sitemap-index.xml"');
    expect(html).toContain(
      '<link rel="alternate" type="application/rss+xml" title="Print" href="/en/rss.xml"',
    );
  });

  it("renders i18n alternate links for all supported languages and x-default", async () => {
    const html = await renderHeadSeo(defaultProps);
    expect(html).toContain('<link rel="alternate" hreflang="x-default"');
    expect(html).toContain('<link rel="alternate" hreflang="en"');
    expect(html).toContain('<link rel="alternate" hreflang="zh-Hans"');
    expect(html).toContain('<link rel="alternate" hreflang="zh-Hant-TW"');
  });

  it("renders OpenGraph and Twitter card metadata with default og image", async () => {
    const html = await renderHeadSeo({
      ...defaultProps,
      type: "article",
      publishedTime: new Date("2025-04-07T00:00:00Z"),
      modifiedTime: new Date("2025-05-01T00:00:00Z"),
    });
    expect(html).toContain('<meta property="og:site_name" content="Print"');
    expect(html).toContain('<meta property="og:type" content="article"');
    expect(html).toContain(
      '<meta property="article:published_time" content="2025-04-07T00:00:00.000Z"',
    );
    expect(html).toContain(
      '<meta property="article:modified_time" content="2025-05-01T00:00:00.000Z"',
    );
    expect(html).toContain('<meta property="og:locale" content="en"');
    expect(html).toContain('<meta property="og:locale:alternate" content="zh-Hans"');
    expect(html).toContain('<meta property="og:locale:alternate" content="zh-Hant-TW"');
    expect(html).toContain('<meta property="og:image" content="http://localhost:4321/og.jpg"');
    expect(html).toContain('<meta property="og:image:width" content="1200"');
    expect(html).toContain('<meta property="og:image:height" content="630"');
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image"');
    expect(html).toContain('<meta name="twitter:image" content="http://localhost:4321/og.jpg"');
  });

  it("renders image metadata when image prop is provided", async () => {
    const html = await renderHeadSeo({
      ...defaultProps,
      image: {
        src: "/images/cover.jpg",
        alt: "Post cover",
        width: 1200,
        height: 630,
      },
    });
    expect(html).toContain(
      '<meta property="og:image" content="http://localhost:4321/images/cover.jpg"',
    );
    expect(html).toContain('<meta property="og:image:alt" content="Post cover"');
    expect(html).toContain('<meta property="og:image:width" content="1200"');
    expect(html).toContain('<meta property="og:image:height" content="630"');
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image"');
    expect(html).toContain(
      '<meta name="twitter:image" content="http://localhost:4321/images/cover.jpg"',
    );
  });

  it("renders WebSite JSON-LD on non-article pages", async () => {
    const html = await renderHeadSeo(defaultProps);
    const json = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1];
    const data = JSON.parse(json ?? "{}");

    expect(data["@type"]).toBe("WebSite");
    expect(data.name).toBe("Print");
    expect(data.mainEntity["@type"]).toBe("Blog");
    // Author falls back to brand.author from site config when no author prop
    // is passed, so the expected type depends on whether the site sets one.
    expect(data.author["@type"]).toBe(
      (enSiteConfig.brand as { author?: unknown }).author ? "Person" : "Organization",
    );
  });

  it("renders BlogPosting JSON-LD with section and author on articles", async () => {
    const html = await renderHeadSeo({
      ...defaultProps,
      title: "Hello",
      type: "article",
      publishedTime: new Date("2026-01-02T00:00:00Z"),
      section: "Engineering",
      author: { name: "Ada", url: "https://example.com/about" },
    });
    const json = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1];
    const data = JSON.parse(json ?? "{}");

    expect(data["@type"]).toBe("BlogPosting");
    expect(data.headline).toBe("Hello");
    expect(data.articleSection).toBe("Engineering");
    expect(data.author).toMatchObject({ "@type": "Person", name: "Ada" });
    expect(html).toContain('<meta property="article:section" content="Engineering"');
    expect(html).toContain('<meta property="article:author" content="https://example.com/about"');
    expect(html).toContain('<meta name="author" content="Ada"');
  });

  it("resolves site-relative video URLs to absolute in VideoObject JSON-LD", async () => {
    const html = await renderHeadSeo({
      ...defaultProps,
      title: "Hello",
      type: "article",
      publishedTime: new Date("2026-01-02T00:00:00Z"),
      video: { src: "/videos/hello.mp4", poster: "/videos/hello.jpg", duration: 90 },
    });
    const json = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1];
    const data = JSON.parse(json ?? "{}");

    expect(data.video).toMatchObject({
      "@type": "VideoObject",
      contentUrl: "http://localhost:4321/videos/hello.mp4",
      thumbnailUrl: "http://localhost:4321/videos/hello.jpg",
      duration: "PT1M30S",
    });
  });

  it("renders robots noindex when noindex is true", async () => {
    const html = await renderHeadSeo({
      ...defaultProps,
      noindex: true,
    });
    expect(html).toContain('<meta name="robots" content="noindex, nofollow"');
  });

  it("omits alternate links for languages that do not have a translation of the page", async () => {
    const html = await renderHeadSeo(
      defaultProps,
      "http://localhost:4321/en/notes/use-the-bluetooth-cli-hard-drive-then-you-can-rebo-20/",
    );
    expect(html).not.toContain('hreflang="zh-Hant-TW"');
    expect(html).not.toContain('hreflang="zh-Hans"');
    expect(html).not.toContain('hreflang="x-default"');
    expect(html).not.toContain('property="og:locale:alternate"');
  });
});
