/**
 * Extract a plain-text meta description from Markdown/MDX body content.
 * Falls back to `fallback` when the body contains no readable prose.
 */
export function buildExcerpt(body: string | undefined, fallback: string, maxLength = 155): string {
  if (!body) return fallback;

  const plain = body
    // Remove fenced code blocks and MDX/HTML tags
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/<[^>]+>/g, " ")
    // Remove markdown images, keep link labels
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    // Strip markdown headings, blockquotes, list markers, emphasis, inline code
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^>\s?/gm, "")
    .replace(/[*_~`]+/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (!plain) return fallback;
  if (plain.length <= maxLength) return plain;

  const sliced = plain.slice(0, maxLength - 1);
  const lastSpace = sliced.lastIndexOf(" ");
  const boundary = lastSpace > maxLength * 0.6 ? sliced.slice(0, lastSpace) : sliced;
  return `${boundary.trimEnd()}…`;
}
