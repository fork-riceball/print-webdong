import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { describe, expect, it } from "vitest";
import PostVideo from "@/components/PostVideo.astro";

const renderPostVideo = async (props: Record<string, unknown>) => {
  const container = await AstroContainer.create();
  return container.renderToString(PostVideo, { props });
};

describe("PostVideo", () => {
  it("renders a non-autoplay player that loads nothing until played", async () => {
    const html = await renderPostVideo({
      video: {
        src: "https://media.example.test/hello.mp4",
        poster: "https://media.example.test/hello.jpg",
        duration: 167,
      },
      title: "Hello",
    });
    const video = html.match(/<video\b[^>]*>/)?.[0] ?? "";

    expect(video).toContain('src="https://media.example.test/hello.mp4"');
    expect(video).toContain('poster="https://media.example.test/hello.jpg"');
    expect(video).toContain("controls");
    expect(video).toContain('preload="none"');
    expect(video).not.toContain("autoplay");
    expect(video).not.toContain("muted");
    expect(video).not.toContain("loop");
    expect(video).toContain('aria-label="Video version of Hello"');
    expect(html).toContain("Video version");
  });

  it("renders collapsed as a compact row that expands to the player", async () => {
    const html = await renderPostVideo({
      video: {
        src: "https://media.example.test/hello.mp4",
        poster: "https://media.example.test/hello.jpg",
        duration: 167,
      },
      title: "Hello",
    });

    // Closed <details>: summary row first, player only revealed on expand.
    expect(html).toContain("<details");
    expect(html).not.toContain("<details open");
    expect(html.indexOf("<summary")).toBeLessThan(html.indexOf("<video"));
    expect(html).toContain("▶");
    expect(html).toContain("2:47");
    // Poster shows as a small lazy thumbnail, not a full-size hero image.
    const img = html.match(/<img\b[^>]*>/)?.[0] ?? "";
    expect(img).toContain('src="https://media.example.test/hello.jpg"');
    expect(img).toContain('loading="lazy"');
    expect(img).toContain("w-16");
  });

  it("formats hour-plus durations and omits the label when unset", async () => {
    const long = await renderPostVideo({
      video: { src: "https://media.example.test/long.mp4", duration: 3723 },
      title: "Long",
    });
    expect(long).toContain("1:02:03");

    const bare = await renderPostVideo({
      video: { src: "https://media.example.test/bare.mp4" },
      title: "Bare",
    });
    expect(bare).not.toMatch(/\d+:\d{2}/);
    expect(bare).not.toContain("<img");
  });

  it("omits the poster attribute when none is set and localizes the label", async () => {
    const html = await renderPostVideo({
      video: { src: "/videos/hello.mp4" },
      title: "你好",
      lang: "zh-tw",
    });
    const video = html.match(/<video\b[^>]*>/)?.[0] ?? "";

    expect(video).toContain('src="/videos/hello.mp4"');
    expect(video).not.toContain("poster=");
    expect(video).toContain('aria-label="你好 的影片版"');
    expect(html).toContain("影片版");
  });
});
