import { describe, expect, it } from "vitest";
import { buildExcerpt } from "@/utils/excerpt";

describe("buildExcerpt", () => {
  it("strips markdown images, links, formatting, and code blocks", () => {
    const md = `
![Diagram](https://example.com/img.png)

Recently I used [CSS Grid](/en/posts/grid/) with \`subgrid\` to solve **layout** issues.

\`\`\`css
.grid { display: grid; }
\`\`\`
`;
    expect(buildExcerpt(md, "Fallback")).toBe(
      "Recently I used CSS Grid with subgrid to solve layout issues.",
    );
  });

  it("falls back when body has no readable text", () => {
    expect(buildExcerpt("![Only image](https://example.com/a.png)", "My Note")).toBe("My Note");
    expect(buildExcerpt(undefined, "My Note")).toBe("My Note");
  });

  it("truncates long text cleanly with an ellipsis", () => {
    const long = "word ".repeat(50);
    const result = buildExcerpt(long, "Fallback", 40);
    expect(result.endsWith("…")).toBe(true);
    expect(result.length).toBeLessThanOrEqual(40);
  });
});
