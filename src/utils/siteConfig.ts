import { getEntry } from "astro:content";
import type { LanguageKey } from "@/i18n/ui";

/**
 * The site configuration for `lang`, from
 * `src/content/website/{lang}/config.json`. Every supported language must
 * provide one, so a missing file fails the build instead of rendering blanks.
 */
export async function getSiteConfig(lang: LanguageKey) {
  const entry = await getEntry("website", lang);
  if (!entry) {
    throw new Error(`Missing site config: src/content/website/${lang}/config.json`);
  }
  return entry.data;
}
