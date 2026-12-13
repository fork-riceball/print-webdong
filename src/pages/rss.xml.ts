import type { APIRoute } from "astro";
import { defaultLang } from "@/i18n/ui";
import { buildLanguageRssFeed, rssResponse } from "@/utils/feed";

/**
 * Root feed for the default language, so the conventional `/rss.xml` URL
 * works alongside the per-language `/{lang}/rss.xml` feeds.
 */
export const GET: APIRoute = async ({ site, url }) =>
  rssResponse(await buildLanguageRssFeed(defaultLang, site ?? url, "/rss.xml"));
