import { describe, expect, it } from "vitest";
import { hasTranslation } from "@/utils/translations";

describe("hasTranslation", () => {
  it("treats static pages as available in every language", () => {
    for (const path of ["/", "/about", "/posts", "/notes"]) {
      expect(hasTranslation(path, "en")).toBe(true);
      expect(hasTranslation(path, "zh-cn")).toBe(true);
      expect(hasTranslation(path, "zh-tw")).toBe(true);
    }
  });

  it("follows which posts each language actually has", () => {
    expect(hasTranslation("/posts/cinema-seats-layout", "en")).toBe(true);
    expect(hasTranslation("/posts/cinema-seats-layout/", "zh-cn")).toBe(true);
    expect(hasTranslation("/posts/cinema-seats-layout/", "zh-tw")).toBe(true);
  });

  it("follows which notes each language actually has", () => {
    expect(hasTranslation("/notes/ai-course/", "zh-tw")).toBe(true);
    expect(hasTranslation("/notes/ai-course/", "en")).toBe(false);
    expect(hasTranslation("/notes/what-is-seo/", "zh-cn")).toBe(true);
  });

  it("follows which categories each language actually has", () => {
    expect(hasTranslation("/posts/categories/css/", "zh-cn")).toBe(true);
    expect(hasTranslation("/notes/categories/css/", "en")).toBe(true);
    expect(hasTranslation("/notes/categories/css/", "zh-cn")).toBe(true);
  });

  it("assumes unknown paths exist rather than crossing out every language", () => {
    expect(hasTranslation("/some/future/page/", "zh-tw")).toBe(true);
  });
});
