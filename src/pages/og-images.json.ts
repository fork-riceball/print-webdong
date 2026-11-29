import type { APIRoute } from "astro";
import { getEntry } from "astro:content";
import { getLangFromId, getSlugFromId } from "@/i18n/utils";
import { notes } from "@/utils/notes";
import { ogImageFilename, type OgKind } from "@/utils/og";
import { publishedPosts } from "@/utils/posts";

interface OgSourceEntry {
  id: string;
  data: {
    headline: string;
    subHeadline?: string;
    excerpt?: string;
    category: string;
    publishDate: Date;
  };
}

function toOgEntries(items: OgSourceEntry[], kind: OgKind, siteName: string) {
  return items.flatMap((item) => {
    const lang = getLangFromId(item.id);
    if (!lang) return [];

    const slug = getSlugFromId(item.id);
    const { headline, subHeadline, excerpt, category, publishDate } = item.data;

    return [
      {
        vars: {
          headline,
          subHeadline: subHeadline || excerpt || "",
          category,
          date: publishDate.toISOString().slice(0, 10),
          lang,
          slug,
          site: siteName,
        },
        out: `dist/og/${ogImageFilename(kind, lang, slug)}`,
      },
    ];
  });
}

export const GET: APIRoute = async () => {
  const config = await getEntry("config", "site");
  const siteName = config?.data.brand.name ?? "Print";

  const entries = [
    ...toOgEntries(publishedPosts, "posts", siteName),
    ...toOgEntries(notes, "notes", siteName),
  ];

  return new Response(JSON.stringify(entries, null, 2), {
    headers: { "Content-Type": "application/json" },
  });
};
