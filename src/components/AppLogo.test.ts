import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { describe, expect, it } from "vitest";
import AppLogo from "@/components/AppLogo.astro";

const renderLogo = async (name: string, href = "/en/") => {
  const container = await AstroContainer.create();
  return container.renderToString(AppLogo, { props: { name, href } });
};

const stripTags = (html: string) => html.replace(/<[^>]+>/g, "");

describe("AppLogo", () => {
  it("renders a link to the given href with the complete brand name", async () => {
    const html = await renderLogo("Print", "/en/");

    expect(html).toContain('href="/en/"');
    expect(stripTags(html).trim()).toBe("Print");
    const cursor = html.match(/<span\b[^>]*data-test="logo-cursor"[^>]*>/)?.[0];
    expect(cursor).toBeDefined();
    expect(cursor).toContain('aria-hidden="true"');
  });

  it("preserves multi-byte Unicode characters when splitting the cursor anchor", async () => {
    const name = "技術筆記 ✍️";
    const html = await renderLogo(name, "/zh-tw/");

    expect(stripTags(html).trim()).toBe(name);
  });
});
