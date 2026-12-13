import type { APIRoute } from "astro";
import { languages, type LanguageKey } from "@/i18n/ui";
import { buildLanguageRssFeed, rssResponse } from "@/utils/feed";

export function getStaticPaths() {
  return Object.keys(languages).map((lang) => ({ params: { lang } }));
}

/** Per-language feed at `/{lang}/rss.xml`. */
export const GET: APIRoute = async ({ params, site, url }) => {
  const lang = params.lang as LanguageKey;
  return rssResponse(await buildLanguageRssFeed(lang, site ?? url, `/${lang}/rss.xml`));
};
