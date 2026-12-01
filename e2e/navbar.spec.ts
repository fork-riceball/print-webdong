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

test("navbar adapts to long brand names across viewports without overflowing or overlapping", async ({
  page,
}) => {
  const longNames = [
    "Antigravity",
    "Antigravity Print Technical Journal for Distributed Systems and Web Engineering",
    "SupercalifragilisticexpialidociousJournal",
  ];

  for (const viewport of [
    { width: 640, height: 720, orientation: "horizontal" as const },
    { width: 1280, height: 720, orientation: "vertical" as const },
  ]) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.goto("/en/");

    const sidebar = page.getByTestId("sidebar");
    const navbar = page.getByTestId("navbar");
    const nav = navbar.getByRole("navigation");
    const themeToggle = page.getByTestId("theme-toggle");
    const main = page.getByRole("main");

    let currentName = brand.name;
    for (const longName of longNames) {
      const logo = navbar.getByRole("link", { name: currentName });
      await logo.evaluate((el, text) => {
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        const textNodes: Text[] = [];
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (node.textContent?.trim()) textNodes.push(node as Text);
        }
        if (textNodes.length >= 2) {
          textNodes[0].textContent = text.slice(0, -1);
          for (let i = 1; i < textNodes.length - 1; i++) textNodes[i].textContent = "";
          textNodes[textNodes.length - 1].textContent = text.slice(-1);
        } else if (textNodes.length === 1) {
          textNodes[0].textContent = text;
        }
      }, longName);
      currentName = longName;

      const updatedLogo = navbar.getByRole("link", { name: longName });
      await expect(updatedLogo).toBeVisible();
      const sidebarBox = (await sidebar.boundingBox())!;
      const navbarBox = (await navbar.boundingBox())!;
      const logoBox = (await updatedLogo.boundingBox())!;
      const navBox = (await nav.boundingBox())!;
      const toggleBox = (await themeToggle.boundingBox())!;
      const mainBox = (await main.boundingBox())!;

      expect(logoBox.x + logoBox.width).toBeLessThanOrEqual(sidebarBox.x + sidebarBox.width + 1);
      expect(navbarBox.y + navbarBox.height).toBeLessThanOrEqual(
        sidebarBox.y + sidebarBox.height + 1,
      );

      if (viewport.orientation === "vertical") {
        expect(navBox.y).toBeGreaterThanOrEqual(logoBox.y + logoBox.height - 1);
        expect(mainBox.x).toBeGreaterThanOrEqual(sidebarBox.x + sidebarBox.width - 1);
      } else {
        expect(navbarBox.x + navbarBox.width).toBeLessThanOrEqual(toggleBox.x + 1);
        expect(mainBox.y).toBeGreaterThanOrEqual(sidebarBox.y + sidebarBox.height - 1);
      }

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
    }
  }
});
