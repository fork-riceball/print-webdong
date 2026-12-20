import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { describe, expect, it } from "vitest";
import Mermaid from "@/components/Mermaid.astro";

type Props = {
  chart: string;
  caption?: string;
  id?: string;
};

const renderDiagram = async (props: Props) => {
  const container = await AstroContainer.create();
  return container.renderToString(Mermaid, { props });
};

describe("Mermaid", () => {
  it("renders Pele's SVG at build time", async () => {
    const html = await renderDiagram({ chart: "flowchart LR\n  A --> B" });

    expect(html).toContain("<svg");
    expect(html).toContain('class="pele pele-flowchart"');
    expect(html).not.toContain("<script");
  });

  it("colors the SVG through CSS variables so themes switch without a re-render", async () => {
    const html = await renderDiagram({ chart: "flowchart LR\n  A --> B" });

    expect(html).toContain("var(--pele-fg");
    expect(html).toContain("var(--pele-bg");
  });

  it("renders the caption and uses it as the figure label", async () => {
    const html = await renderDiagram({
      chart: "flowchart LR\n  A --> B",
      caption: "A retry flow",
    });

    expect(html).toContain('<figcaption class="label mt-2">A retry flow</figcaption>');
    expect(html).toContain('aria-label="A retry flow"');
  });

  it("ships a reflowed and a natural-size variant for a wide left-to-right diagram", async () => {
    // Five labelled stages in a row: far wider than the prose column, so
    // Pele reflows it top-to-bottom for the column and keeps the row for
    // articles wide enough to break out into.
    const chart = [
      "flowchart LR",
      '  S0["Before<br/>encrypt: legacy<br/>decrypt: legacy"]',
      '  S1["Transition<br/>encrypt: v1<br/>decrypt: v1, legacy"]',
      '  S2["Stable<br/>encrypt: v1<br/>decrypt: v1"]',
      '  S3["Transition<br/>encrypt: v2<br/>decrypt: v2, v1"]',
      '  S4["Stable<br/>encrypt: v2<br/>decrypt: v2"]',
      "  S0 --> S1 --> S2 --> S3 --> S4",
    ].join("\n");
    const html = await renderDiagram({ chart, id: "mermaid-1-1" });

    expect(html).toContain('class="mermaid mermaid-narrow"');
    expect(html).toContain('class="mermaid mermaid-wide"');
    expect(html.match(/<svg/g)).toHaveLength(2);
    // The container query swaps variants by article width, no client JS.
    expect(html).toContain("@container (min-width:");
    expect(html).not.toContain("<script");
    // The figure may break out up to the natural width of the wide variant.
    const displayWidth = Number(html.match(/--mermaid-width: (\d+)px/)?.[1]);
    expect(displayWidth).toBeGreaterThan(640);
  });

  it("keeps a single variant for a diagram that fits the column", async () => {
    const html = await renderDiagram({ chart: "flowchart LR\n  A --> B" });

    expect(html.match(/<svg/g)).toHaveLength(1);
    expect(html).not.toContain("mermaid-wide");
    expect(html).not.toContain("@container");
  });

  it("fails the build when the diagram cannot be rendered", async () => {
    await expect(renderDiagram({ chart: "flowchart TD\n  A -->" })).rejects.toThrow(
      /Could not render a Mermaid diagram/,
    );
  });
});
