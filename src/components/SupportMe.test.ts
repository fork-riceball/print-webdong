import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { describe, expect, it } from "vitest";
import SupportMe from "@/components/SupportMe.astro";

const renderSupportMe = async (props: Record<string, unknown>) => {
  const container = await AstroContainer.create();
  return container.renderToString(SupportMe, { props });
};

describe("SupportMe", () => {
  it("renders the default message with the brand name and links inline", async () => {
    const html = await renderSupportMe({
      supportMe: {
        links: [
          { name: "feel free to give a star on GitHub", url: "https://github.com/example/project" },
          { name: "Ko-fi", url: "https://ko-fi.com/example" },
        ],
      },
      brandName: "Example",
      lang: "en",
    });

    expect(html).toContain("[support]");
    expect(html).toContain(
      "Example is maintained daily with love and is free and open source. If you find the articles helpful,",
    );
    expect(html).toContain('href="https://github.com/example/project"');
    expect(html).toContain("feel free to give a star on GitHub");
    expect(html).toContain('href="https://ko-fi.com/example"');
    expect(html).toContain("If you have any questions, please leave a message for discussion.");
    // Links sit inside the sentence, before the closing line.
    expect(html.indexOf("Ko-fi")).toBeLessThan(html.indexOf("If you have any questions"));
  });

  it("uses a custom message, interpolating {name} and {links}", async () => {
    const html = await renderSupportMe({
      supportMe: {
        message:
          "{name}每日用愛經營且免費開源，如果文章對您有幫助，{links}。文章有任何問題都歡迎留言討論。",
        links: [{ name: "歡迎於 GitHub 上給顆星", url: "https://github.com/example/project" }],
      },
      brandName: "網頁東東",
      lang: "zh-tw",
    });

    expect(html).toContain("[支持]");
    expect(html).toContain("網頁東東每日用愛經營且免費開源，如果文章對您有幫助，");
    expect(html).toContain("歡迎於 GitHub 上給顆星");
    expect(html).toContain("。文章有任何問題都歡迎留言討論。");
  });

  it("puts a space between an English brand name and the Chinese copy", async () => {
    const html = await renderSupportMe({
      supportMe: {
        links: [{ name: "歡迎於 GitHub 上給顆星", url: "https://github.com/example/project" }],
      },
      brandName: "Print",
      lang: "zh-tw",
    });

    expect(html).toContain("Print 每日用愛經營且免費開源");
  });

  it("appends the links when a custom message has no {links}", async () => {
    const html = await renderSupportMe({
      supportMe: {
        message: "Support {name}:",
        links: [{ name: "Ko-fi", url: "https://ko-fi.com/example" }],
      },
      brandName: "Example",
      lang: "en",
    });

    expect(html).toContain("Support Example:");
    expect(html.indexOf("Support Example:")).toBeLessThan(html.indexOf("Ko-fi"));
  });

  it("renders nothing when supportMe is unset or has no links", async () => {
    expect(await renderSupportMe({ brandName: "Example" })).not.toContain("support-me");
    expect(await renderSupportMe({ supportMe: { links: [] }, brandName: "Example" })).not.toContain(
      "support-me",
    );
  });
});
