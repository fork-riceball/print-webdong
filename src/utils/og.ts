import { existsSync } from "node:fs";
import { join } from "node:path";
import type { LanguageKey } from "@/i18n/ui";

export type OgKind = "posts" | "notes";

/**
 * Flat filename inside `og/` so `goog` only needs `dist/og` to exist
 * regardless of locale or nested slug segments.
 */
export function ogImageFilename(kind: OgKind, lang: LanguageKey, slug: string): string {
  return `${kind}--${lang}--${slug.replaceAll("/", "--")}.png`;
}

/**
 * Resolve the generated OG image metadata for a post or note when `GENERATE_OG`
 * is enabled (CI builds) or when the file already exists under `public/og/`.
 */
export function resolveOgImage({
  kind,
  lang,
  slug,
  alt,
}: {
  kind: OgKind;
  lang: LanguageKey;
  slug: string;
  alt: string;
}) {
  const filename = ogImageFilename(kind, lang, slug);
  const src = `/og/${filename}`;
  const hasOgImage =
    process.env.GENERATE_OG === "true" ||
    existsSync(join(process.cwd(), "public", "og", filename));

  return hasOgImage ? { src, alt, width: 1200, height: 630 } : undefined;
}
