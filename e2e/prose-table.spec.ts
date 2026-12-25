import { expect, test, type Page } from "@playwright/test";

// No fixture post contains a table, so inject one into the seeded
// e2e-category-post (demo posts may not exist on a real site) with the long
// unbreakable cell strings that used to force the page wider than a phone.
const injectWideTable = async (page: Page) => {
  await page.goto("/en/posts/e2e-category-post/");
  await page.evaluate(() => {
    const table = document.createElement("table");
    table.innerHTML = `
      <thead><tr><th>Input</th><th>Output</th><th>Changed</th></tr></thead>
      <tbody>
        <tr><td><code>Unversioned</code> legacy data</td><td><code>ratchet:2:mk1:...</code></td><td><code>true</code></td></tr>
        <tr><td><code>ratchet:1:mk1:...</code></td><td><code>ratchet:2:mk1:...</code></td><td><code>true</code></td></tr>
        <tr><td><code>ratchet:2:mk1:...</code></td><td>returned as-is</td><td><code>false</code></td></tr>
      </tbody>`;
    document.querySelector(".prose")?.append(table);
  });
  return page.locator(".prose table");
};

test("a wide table scrolls inside the column instead of overflowing the page", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const table = await injectWideTable(page);

  const sizes = await table.evaluate((el) => ({
    clientWidth: el.clientWidth,
    scrollWidth: el.scrollWidth,
    pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  }));
  expect(sizes.scrollWidth).toBeGreaterThan(sizes.clientWidth);
  expect(sizes.pageOverflow).toBeLessThanOrEqual(0);
});

test("a table still spans the prose column when it fits", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const table = await injectWideTable(page);

  const widths = await table.evaluate((el) => ({
    table: el.getBoundingClientRect().width,
    prose: el.closest(".prose")?.getBoundingClientRect().width ?? 0,
  }));
  expect(widths.table).toBeCloseTo(widths.prose, 0);
});
