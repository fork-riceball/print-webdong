import type { APIRoute } from "astro";
import { languages, languageTags, type LanguageKey } from "@/i18n/ui";
import { getSlugFromId } from "@/i18n/utils";
import { absoluteUrl } from "@/utils/base";
import { buildExcerpt } from "@/utils/excerpt";
import { buildLlmsTxt, type LlmsLanguage } from "@/utils/llms";
import { notesByLang } from "@/utils/notes";
import { postsByCategoryForLang, postsByLang } from "@/utils/posts";
import { slugify } from "@/utils/slug";
import { getSiteConfig } from "@/utils/siteConfig";

/** Recent-entry caps per language, so the index stays a summary, not an archive. */
const MAX_POSTS = 3;
const MAX_NOTES = 3;

/**
 * `/llms.txt`: a Markdown index of the site's identity, key pages, and recent
 * entries per language for AI systems. Drafts are excluded, as in the feeds.
 * Without a configured `site` (development) links fall back to the request
 * origin so the file still renders.
 */
export const GET: APIRoute = async ({ site, url }) => {
  const origin = site ?? url;

  const languageSections: LlmsLanguage[] = await Promise.all(
    (Object.keys(languages) as LanguageKey[]).map(async (lang) => {
      const { brand } = await getSiteConfig(lang);
      return {
        name: languages[lang],
        languageTag: languageTags[lang],
        siteName: brand.name,
        slogan: brand.slogan,
        description: brand.description,
        author: brand.author,
        homeUrl: absoluteUrl(`/${lang}/`, origin),
        postsUrl: absoluteUrl(`/${lang}/posts/`, origin),
        notesUrl: absoluteUrl(`/${lang}/notes/`, origin),
        aboutUrl: absoluteUrl(`/${lang}/about/`, origin),
        rssUrl: absoluteUrl(`/${lang}/rss.xml`, origin),
        categories: postsByCategoryForLang(lang).map(({ category, posts }) => ({
          title: category,
          url: absoluteUrl(`/${lang}/posts/categories/${slugify(category)}/`, origin),
          excerpt: `${posts.filter((post) => !post.data.isDraft).length} posts`,
        })),
        posts: postsByLang(lang)
          .filter((post) => !post.data.isDraft)
          .slice(0, MAX_POSTS)
          .map((post) => ({
            title: post.data.headline,
            url: absoluteUrl(`/${lang}/posts/${getSlugFromId(post.id)}/`, origin),
            excerpt: post.data.excerpt,
          })),
        notes: notesByLang(lang)
          .slice(0, MAX_NOTES)
          .map((note) => ({
            title: note.data.headline,
            url: absoluteUrl(`/${lang}/notes/${getSlugFromId(note.id)}/`, origin),
            excerpt: buildExcerpt(note.body, note.data.headline),
          })),
      };
    }),
  );

  return new Response(
    buildLlmsTxt({
      languages: languageSections,
      sitemapUrl: absoluteUrl("/sitemap-index.xml", origin),
    }),
    { headers: { "Content-Type": "text/plain; charset=utf-8" } },
  );
};
