import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";

// Derive expectations from the same site config the page renders from, so
// rebranding the site never breaks this test.
const config = JSON.parse(
  readFileSync(
    fileURLToPath(new URL("../src/content/website/en/config.json", import.meta.url)),
    "utf8",
  ),
) as { brand: { name: string; slogan?: string; description: string } };
const { brand } = config;

const categoryHeadings = (page: Page) => page.getByRole("main").getByRole("heading", { level: 3 });

const headingPositions = (page: Page) =>
  categoryHeadings(page).evaluateAll((headings) =>
    headings.map((heading) => {
      const { x, y } = heading.getBoundingClientRect();
      return { x: Math.round(x), y: Math.round(y) };
    }),
  );

test("home page renders through the base layout", async ({ page }) => {
  await page.goto("/en/");

  // Homepage title is "slogan · name" when a slogan is configured, else the
  // brand name alone — derive it from config so either choice passes.
  await expect(page).toHaveTitle(brand.slogan ? `${brand.slogan} · ${brand.name}` : brand.name);
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.locator('meta[name="viewport"]')).toHaveAttribute(
    "content",
    "width=device-width, initial-scale=1, viewport-fit=cover",
  );
  await expect(page.locator('meta[name="description"]')).toHaveAttribute(
    "content",
    brand.description,
  );
  await expect(page.getByRole("heading", { level: 1 })).toContainText(brand.name);
  // The slogan is the visible intro line when configured; the (potentially
  // paragraph-length) description stays in the meta tag only.
  if (brand.slogan) {
    await expect(page.getByRole("main").getByText(brand.slogan)).toBeVisible();
  }
  await expect(page.locator('link[type="application/rss+xml"]')).toHaveAttribute(
    "href",
    "/en/rss.xml",
  );
});

test("category lists expand into several columns on a wide screen", async ({ page }) => {
  // Two 600px columns, the 32px gap and page padding need ~1256px of content,
  // and the sidebar can take another 240px, so use a viewport comfortably
  // wider than ~1504px.
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto("/en/");

  const positions = await headingPositions(page);
  expect(positions.length).toBeGreaterThan(1);

  // At least two categories share the first row, laid out side by side.
  const firstRow = positions.filter((position) => Math.abs(position.y - positions[0].y) < 2);
  expect(firstRow.length).toBeGreaterThan(1);
  expect(new Set(firstRow.map((position) => position.x)).size).toBeGreaterThan(1);
});

test("category lists stack into a single column on a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto("/en/");

  const positions = await headingPositions(page);
  expect(new Set(positions.map((position) => position.x)).size).toBe(1);
});
