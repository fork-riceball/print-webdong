import { describe, expect, it } from "vitest";
import { buildNav, isPathActive } from "@/utils/nav";

const translatePath = (path: string) => `/en${path}`;

describe("buildNav", () => {
  it("keeps each label, localizes each url, and keeps the path, preserving order", () => {
    const nav = buildNav(
      [
        { name: "Home", url: "/" },
        { name: "Posts", url: "/posts", hideOnMobile: true },
      ],
      translatePath,
    );

    expect(nav).toEqual([
      { name: "Home", url: "/en/", path: "/" },
      { name: "Posts", url: "/en/posts", path: "/posts", hideOnMobile: true },
    ]);
  });

  it("returns an empty list for empty navigation", () => {
    expect(buildNav([], translatePath)).toEqual([]);
  });
});

describe("isPathActive", () => {
  it("matches the current path exactly", () => {
    expect(isPathActive("/posts", "/posts")).toBe(true);
  });

  it("matches a page nested under the target path", () => {
    expect(isPathActive("/posts/hello-world", "/posts")).toBe(true);
    expect(isPathActive("/posts/categories/css", "/posts")).toBe(true);
  });

  it("ignores a sibling path that merely shares a prefix", () => {
    expect(isPathActive("/posts-archive", "/posts")).toBe(false);
    expect(isPathActive("/notes", "/posts")).toBe(false);
  });

  it("marks the root active only on the root", () => {
    expect(isPathActive("/", "/")).toBe(true);
    expect(isPathActive("/posts", "/")).toBe(false);
  });

  it("ignores trailing slashes when comparing", () => {
    expect(isPathActive("/posts/", "/posts")).toBe(true);
    expect(isPathActive("/posts", "/posts/")).toBe(true);
  });
});
