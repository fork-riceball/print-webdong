import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { describe, expect, it } from "vitest";
import PostHeader, { type Props } from "@/components/PostHeader.astro";

const renderPostHeader = async (props: Partial<Props> = {}) => {
  const container = await AstroContainer.create();
  return container.renderToString(PostHeader, {
    props: {
      headline: "Post Headline",
      subHeadline: "Post Subheadline",
      category: "Engineering",
      publishDate: new Date("2025-02-03T00:00:00Z"),
      lang: "en",
      ...props,
    },
  });
};

describe("PostHeader", () => {
  it("renders subHeadline when it differs from headline", async () => {
    const html = await renderPostHeader({
      headline: "Post Headline",
      subHeadline: "Post Subheadline",
    });

    expect(html).toContain("Post Headline");
    expect(html).toContain("Post Subheadline");
  });

  it("hides subHeadline when it matches headline", async () => {
    const html = await renderPostHeader({
      headline: "Same Title",
      subHeadline: "Same Title",
    });

    expect(html.match(/Same Title/g)).toHaveLength(1);
  });

  it("hides subHeadline when it matches headline after trimming", async () => {
    const html = await renderPostHeader({
      headline: "Same Title",
      subHeadline: "  Same Title  ",
    });

    expect(html.match(/Same Title/g)).toHaveLength(1);
  });

  it("hides subHeadline when it is empty", async () => {
    const html = await renderPostHeader({
      headline: "Only Headline",
      subHeadline: "",
    });

    expect(html).toContain("Only Headline");
    expect(html.match(/<p\b/g)).toHaveLength(1);
  });
});
