import { expect, test } from "@playwright/test";

// The seeded e2e-mermaid-wide fixture's diagram is a wide left-to-right
// pipeline: it reflows top-to-bottom in the prose column and keeps its row
// layout when the article is wide enough for it to break out of the column.
// Seeded (scripts/seed-e2e.mjs) rather than a demo post, so sites that
// deleted the theme's demo content still run this spec.
const dualFigure = ".mermaid-figure:has(.mermaid-wide)";

test("a wide diagram breaks out of the prose column when the article has room", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto("/en/posts/e2e-mermaid-wide/");

  const figure = page.locator(dualFigure).first();
  await expect(figure.locator(".mermaid-wide")).toBeVisible();
  await expect(figure.locator(".mermaid-narrow")).toBeHidden();

  const widths = await figure.evaluate((el) => ({
    figure: el.getBoundingClientRect().width,
    prose: el.closest(".prose")?.getBoundingClientRect().width ?? 0,
  }));
  expect(widths.figure).toBeGreaterThan(widths.prose);
});

test("a wide diagram reflows instead of shrinking on a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/en/posts/e2e-mermaid-wide/");

  const figure = page.locator(dualFigure).first();
  await expect(figure.locator(".mermaid-narrow")).toBeVisible();
  await expect(figure.locator(".mermaid-wide")).toBeHidden();

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
