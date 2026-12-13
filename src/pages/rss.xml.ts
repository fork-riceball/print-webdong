import type { APIRoute } from "astro";
import { buildSiteRssFeed, rssResponse } from "@/utils/feed";

/**
 * Root feed at the conventional `/rss.xml` URL: every language interleaved
 * newest first, alongside the per-language `/{lang}/rss.xml` feeds.
 */
export const GET: APIRoute = async ({ site, url }) =>
  rssResponse(await buildSiteRssFeed(site ?? url));
