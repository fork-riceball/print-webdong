import type { APIRoute } from "astro";
import { languages, type LanguageKey } from "@/i18n/ui";
import { getLangFromId, getSlugFromId } from "@/i18n/utils";
import { notes } from "@/utils/notes";
import { ogImageFilename, type OgKind } from "@/utils/og";
import { publishedPosts } from "@/utils/posts";
import { getSiteConfig } from "@/utils/siteConfig";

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

function toOgEntries(items: OgSourceEntry[], kind: OgKind, siteNames: Record<LanguageKey, string>) {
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
          slug,
          site: siteNames[lang],
        },
        out: `dist/og/${ogImageFilename(kind, lang, slug)}`,
      },
    ];
  });
}

export const GET: APIRoute = async () => {
  const siteNames = Object.fromEntries(
    await Promise.all(
      (Object.keys(languages) as LanguageKey[]).map(
        async (lang) => [lang, (await getSiteConfig(lang)).brand.name] as const,
      ),
    ),
  ) as Record<LanguageKey, string>;

  const entries = [
    ...toOgEntries(publishedPosts, "posts", siteNames),
    ...toOgEntries(notes, "notes", siteNames),
  ];

  return new Response(JSON.stringify(entries, null, 2), {
    headers: { "Content-Type": "application/json" },
  });
};
