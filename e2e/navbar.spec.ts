import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { useTranslatedPath } from "../src/i18n/utils";

// Derive expectations from the same sources of truth the page renders from, so
// editing the navigation config never breaks this test, but
// dropping or mangling a link in the navbar does.
const config = JSON.parse(
  readFileSync(
    fileURLToPath(new URL("../src/content/website/en/config.json", import.meta.url)),
    "utf8",
  ),
) as {
  brand: { name: string };
  navigation: { name: string; url: string; hideOnMobile?: boolean }[];
};
const { brand, navigation } = config;
const translatePath = useTranslatedPath("en");

test("navbar renders the navigation defined in the site config", async ({ page }) => {
  await page.goto("/en/");

  const nav = page.getByTestId("navbar").getByRole("navigation");
  await expect(nav).toBeVisible();

  const links = nav.getByRole("link");
  await expect(links).toHaveCount(navigation.length);

  for (const [index, item] of navigation.entries()) {
    const link = links.nth(index);
    await expect(link).toHaveText(item.name);
    await expect(link).toHaveAttribute("href", translatePath(item.url));
  }
});

test("every page shows the navbar with the site logo linking home", async ({ page }) => {
  for (const path of ["/en/", "/en/posts/"]) {
    await page.goto(path);

    const navbar = page.getByTestId("navbar");
    await expect(navbar).toBeVisible();
    await expect(navbar.getByRole("link", { name: brand.name })).toHaveAttribute("href", "/en/");
    await expect(navbar.getByRole("navigation")).toBeVisible();
  }
});

test("hides navigation items flagged for mobile viewports", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto("/en/");

  const nav = page.getByTestId("navbar").getByRole("navigation");
  for (const item of navigation) {
    const link = nav.getByRole("link", { name: item.name, exact: true });
    if (item.hideOnMobile) await expect(link).not.toBeVisible();
    else await expect(link).toBeVisible();
  }
});
