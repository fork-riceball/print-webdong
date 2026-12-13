import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildSitemapAlternates,
  collectContentIndex,
  contentFileUrlPath,
  normalizeContentDate,
  parseContentFrontmatter,
} from "@/utils/sitemap";

describe("normalizeContentDate", () => {
  it("treats date-only values as UTC calendar days", () => {
    expect(normalizeContentDate("2026-01-02")).toBe("2026-01-02T00:00:00.000Z");
    expect(normalizeContentDate('"2026-01-02"')).toBe("2026-01-02T00:00:00.000Z");
  });

  it("keeps full timestamps and rejects junk", () => {
    expect(normalizeContentDate("2026-01-02T03:04:05Z")).toBe("2026-01-02T03:04:05.000Z");
    expect(normalizeContentDate("not-a-date")).toBeUndefined();
    expect(normalizeContentDate(undefined)).toBeUndefined();
  });
});

describe("parseContentFrontmatter", () => {
  it("reads publish/modified dates and the draft flag", () => {
    const parsed = parseContentFrontmatter(
      [
        "---",
        "isDraft: true",
        "publishDate: 2026-01-02",
        "lastModifiedDate: 2026-02-03",
        "---",
        "Body",
      ].join("\n"),
    );

    expect(parsed).toEqual({
      publishDate: "2026-01-02T00:00:00.000Z",
      lastModifiedDate: "2026-02-03T00:00:00.000Z",
      isDraft: true,
    });
  });

  it("defaults to not-a-draft without frontmatter", () => {
    expect(parseContentFrontmatter("No frontmatter")).toEqual({ isDraft: false });
  });
});

describe("contentFileUrlPath", () => {
  it("maps entry files to their detail-page paths", () => {
    expect(contentFileUrlPath("post", join("en", "hello-world", "index.mdx"))).toBe(
      "/en/posts/hello-world/",
    );
    expect(contentFileUrlPath("note", join("zh-tw", "quick-note", "index.md"))).toBe(
      "/zh-tw/notes/quick-note/",
    );
    expect(contentFileUrlPath("post", join("en", "flat.mdx"))).toBe("/en/posts/flat/");
  });

  it("rejects non-entry files", () => {
    expect(contentFileUrlPath("post", join("en", "hello-world", "cover.png"))).toBeUndefined();
    expect(contentFileUrlPath("post", "index.mdx")).toBeUndefined();
  });
});

describe("collectContentIndex", () => {
  it("scans posts and notes, preferring lastModifiedDate and skipping drafts", () => {
    const root = mkdtempSync(join(tmpdir(), "print-sitemap-"));
    const write = (path: string, content: string) => {
      mkdirSync(join(root, path, ".."), { recursive: true });
      writeFileSync(join(root, path), content);
    };
    write(
      join("src", "content", "post", "en", "hello", "index.mdx"),
      "---\nisDraft: false\npublishDate: 2026-01-02\nlastModifiedDate: 2026-02-03\n---\n",
    );
    write(
      join("src", "content", "post", "en", "draft", "index.mdx"),
      "---\nisDraft: true\npublishDate: 2026-01-02\n---\n",
    );
    write(
      join("src", "content", "note", "zh-tw", "quick", "index.mdx"),
      "---\npublishDate: 2026-03-04\n---\n",
    );

    const { lastmod, paths } = collectContentIndex(root);

    expect(lastmod.get("/en/posts/hello/")).toBe("2026-02-03T00:00:00.000Z");
    expect(lastmod.get("/zh-tw/notes/quick/")).toBe("2026-03-04T00:00:00.000Z");
    expect(lastmod.has("/en/posts/draft/")).toBe(false);
    expect(paths.has("/en/posts/hello/")).toBe(true);
    expect(paths.has("/en/posts/draft/")).toBe(false);
  });

  it("returns an empty index when the content tree is missing", () => {
    const index = collectContentIndex(join(tmpdir(), "print-sitemap-missing"));
    expect(index.lastmod).toEqual(new Map());
    expect(index.paths.size).toBe(0);
  });
});

describe("buildSitemapAlternates", () => {
  const locales = { en: "en", "zh-cn": "zh-Hans", "zh-tw": "zh-Hant-TW" };
  const index = {
    lastmod: new Map(),
    paths: new Set(["/en/posts/hello/", "/zh-tw/posts/hello/"]),
    categoryPaths: new Set(["/en/posts/categories/ai/"]),
  };
  const build = (path: string) =>
    buildSitemapAlternates(path, "https://example.com", locales, "en", index);

  it("only advertises translations that exist, plus x-default", () => {
    expect(build("/en/posts/hello/")).toEqual([
      { lang: "en", url: "https://example.com/en/posts/hello/" },
      { lang: "x-default", url: "https://example.com/en/posts/hello/" },
      { lang: "zh-Hant-TW", url: "https://example.com/zh-tw/posts/hello/" },
    ]);
  });

  it("omits a lone self-reference for untranslated categories", () => {
    expect(build("/en/posts/categories/ai/")).toEqual([]);
  });

  it("alternates static routes in every language", () => {
    expect(build("/zh-tw/about/").map((a) => a.lang)).toEqual([
      "en",
      "x-default",
      "zh-Hans",
      "zh-Hant-TW",
    ]);
  });
});
