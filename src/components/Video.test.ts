import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { describe, expect, it } from "vitest";
import Video from "@/components/Video.astro";

const renderVideo = async () => {
  const container = await AstroContainer.create();
  return container.renderToString(Video, {
    props: {
      width: 1200,
      height: 600,
      data: [
        { type: "webm", src: "https://media.example.test/demo.webm" },
        { type: "mp4", src: "https://media.example.test/demo.mp4" },
      ],
    },
  });
};

describe("Video", () => {
  it("renders every existing data source in its supplied order", async () => {
    const html = await renderVideo();

    const webm = html.indexOf('src="https://media.example.test/demo.webm" type="video/webm"');
    const mp4 = html.indexOf('src="https://media.example.test/demo.mp4" type="video/mp4"');

    expect(webm).toBeGreaterThan(-1);
    expect(mp4).toBeGreaterThan(webm);
  });

  it("keeps the existing animated-demo playback behavior", async () => {
    const html = await renderVideo();
    const video = html.match(/<video\b[^>]*>/)?.[0] ?? "";

    expect(video).toContain("autoplay");
    expect(video).toContain("muted");
    expect(video).toContain("playsinline");
    expect(video).toContain("loop");
    expect(video).toContain("controls");
  });
});
