import { existsSync } from "node:fs";
import { join } from "node:path";
import type { LanguageKey } from "@/i18n/ui";

export type OgKind = "posts" | "notes";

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
  const src = `/og/${kind}/${lang}/${slug}.png`;
  const hasOgImage =
    process.env.GENERATE_OG === "true" ||
    existsSync(join(process.cwd(), "public", "og", kind, lang, `${slug}.png`));

  return hasOgImage ? { src, alt, width: 1200, height: 630 } : undefined;
}
