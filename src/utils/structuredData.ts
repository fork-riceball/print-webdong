/**
 * Schema.org JSON-LD for the site and its articles.
 *
 * Everything here is config-driven: the author comes from the optional
 * `brand.author` in `src/content/website/{lang}/config.json`, falling back to
 * the brand itself as an Organization so a fresh install still emits valid
 * structured data without inventing a person.
 */

export interface BrandAuthor {
  name: string;
  url?: string;
  sameAs?: string[];
}

export interface StructuredDataInput {
  type: "website" | "article";
  siteName: string;
  siteDescription: string;
  /** Absolute URL of the language home page. */
  siteUrl: string;
  /** Absolute canonical URL of the current page. */
  pageUrl: string;
  /** Raw page title (article headline), without the site-name suffix. */
  title: string;
  description: string;
  /** BCP 47 language tag, e.g. `en` or `zh-Hant-TW`. */
  languageTag: string;
  imageUrl?: string;
  publishedTime?: Date;
  modifiedTime?: Date;
  /** Article category, emitted as `articleSection`. */
  section?: string;
  author?: BrandAuthor;
  /** Brand social profile URLs, merged into `sameAs`. */
  socialUrls?: string[];
}

const dedupe = (urls: (string | undefined)[]): string[] => [
  ...new Set(urls.filter((url): url is string => Boolean(url))),
];

const authorEntity = (input: StructuredDataInput) => {
  if (input.author) {
    const sameAs = dedupe([...(input.author.sameAs ?? []), ...(input.socialUrls ?? [])]);
    return {
      "@type": "Person",
      name: input.author.name,
      ...(input.author.url ? { url: input.author.url } : {}),
      ...(sameAs.length > 0 ? { sameAs } : {}),
    };
  }
  const sameAs = dedupe(input.socialUrls ?? []);
  return {
    "@type": "Organization",
    name: input.siteName,
    url: input.siteUrl,
    ...(sameAs.length > 0 ? { sameAs } : {}),
  };
};

const publisherEntity = (input: StructuredDataInput) => {
  const sameAs = dedupe(input.socialUrls ?? []);
  return {
    "@type": "Organization",
    name: input.siteName,
    url: input.siteUrl,
    ...(sameAs.length > 0 ? { sameAs } : {}),
  };
};

const blogEntity = (input: StructuredDataInput) => ({
  "@type": "Blog",
  name: input.siteName,
  description: input.siteDescription,
  url: input.siteUrl,
  inLanguage: input.languageTag,
  author: authorEntity(input),
  publisher: publisherEntity(input),
});

export function buildStructuredData(input: StructuredDataInput): Record<string, unknown> {
  if (input.type === "article") {
    return {
      "@context": "https://schema.org",
      "@type": "BlogPosting",
      headline: input.title,
      description: input.description,
      ...(input.imageUrl ? { image: input.imageUrl } : {}),
      ...(input.publishedTime ? { datePublished: input.publishedTime.toISOString() } : {}),
      ...((input.modifiedTime ?? input.publishedTime)
        ? { dateModified: (input.modifiedTime ?? input.publishedTime)?.toISOString() }
        : {}),
      ...(input.section ? { articleSection: input.section } : {}),
      inLanguage: input.languageTag,
      url: input.pageUrl,
      mainEntityOfPage: { "@type": "WebPage", "@id": input.pageUrl },
      author: authorEntity(input),
      publisher: publisherEntity(input),
      isPartOf: blogEntity(input),
    };
  }

  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: input.siteName,
    description: input.siteDescription,
    url: input.siteUrl,
    inLanguage: input.languageTag,
    author: authorEntity(input),
    publisher: publisherEntity(input),
    mainEntity: blogEntity(input),
  };
}

/**
 * Serialize JSON-LD for inline `<script>` embedding. `<` is escaped so a
 * headline containing `</script>` can never break out of the element.
 */
export const serializeJsonLd = (data: Record<string, unknown>): string =>
  JSON.stringify(data).replaceAll("<", "\\u003c");
