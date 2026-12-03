import { expect, test } from "@playwright/test";
import { defaultLang, languageTags, languages, ui, type TranslationKey } from "../src/i18n/ui";

// Resolve the same translation the page renders, rather than pinning copy or
// the default language in the test. Changing `defaultLang` or a translation
// should not break these assertions.
const translate = (lang: keyof typeof languages, key: TranslationKey): string =>
  ui[lang][key] ?? ui[defaultLang][key] ?? key;

const languageKeys = Object.keys(languages) as (keyof typeof languages)[];

test("the 404 page is stamped in the language prefix of the missing URL", async ({ page }) => {
  for (const lang of languageKeys) {
    await page.goto(`/${lang}/never-printed/`);

    await expect(page.locator('[data-404="kicker"]')).toHaveText(translate(lang, "notfound.kicker"));
    await expect(page.locator('[data-404="title"]')).toHaveText(translate(lang, "notfound.title"));
    await expect(page.locator('[data-404="path"]')).toHaveText(`/${lang}/never-printed/`);

    // The exit links are retargeted to the detected language, too.
    await expect(page.locator('[data-404="back"]')).toHaveAttribute("href", `/${lang}/`);
    await expect(page.locator('[data-404="posts"]')).toHaveAttribute("href", `/${lang}/posts/`);
    await expect(page.locator("html")).toHaveAttribute("lang", languageTags[lang]);
  }
});

test("the 404 page falls back to the default language without a prefix", async ({ page }) => {
  await page.goto("/never-printed/");

  await expect(page.locator('[data-404="kicker"]')).toHaveText(
    translate(defaultLang, "notfound.kicker"),
  );
  await expect(page.locator('[data-404="title"]')).toHaveText(
    translate(defaultLang, "notfound.title"),
  );
  await expect(page.locator('[data-404="path"]')).toHaveText("/never-printed/");
  await expect(page.locator('[data-404="back"]')).toHaveAttribute("href", `/${defaultLang}/`);
  await expect(page.locator('[data-404="posts"]')).toHaveAttribute(
    "href",
    `/${defaultLang}/posts/`,
  );
  await expect(page.locator("html")).toHaveAttribute("lang", languageTags[defaultLang]);
});
