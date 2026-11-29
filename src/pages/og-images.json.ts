import type { APIRoute } from "astro";
import { getEntry } from "astro:content";
import { getLangFromId, getSlugFromId } from "@/i18n/utils";
import { publishedPosts } from "@/utils/posts";

export const GET: APIRoute = async () => {
  const config = await getEntry("config", "site");
  const siteName = config?.data.brand.name ?? "Print";

  const entries = publishedPosts.flatMap((post) => {
    const lang = getLangFromId(post.id);
    if (!lang) return [];

    const slug = getSlugFromId(post.id);
    const { headline, subHeadline, excerpt, category, publishDate } = post.data;

    return [
      {
        vars: {
          headline,
          subHeadline: subHeadline || excerpt,
          category,
          date: publishDate.toISOString().slice(0, 10),
          lang,
          slug,
          site: siteName,
        },
        out: `dist/og/${lang}/${slug}.png`,
      },
    ];
  });

  return new Response(JSON.stringify(entries, null, 2), {
    headers: { "Content-Type": "application/json" },
  });
};
