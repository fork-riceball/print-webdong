import { mkdir, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const projectRoot = resolve(import.meta.dirname, "..");
const postsRoot = resolve(projectRoot, "src/content/post/en");

const fixtures = [
  {
    dir: resolve(postsRoot, "e2e-expressive-code-demo"),
    content: `---
isDraft: false
subHeadline: "Highlight lines, show a diff, and give a snippet a frame — without leaving Markdown."
headline: "Expressive Code: code blocks that explain themselves"
excerpt: "Expressive Code replaces the plain code block with a theme-aware frame, a copy button, and annotations that point at the line that matters."
category: "CI-CD"
publishDate: 2026-10-23
---

## Highlighting

\`\`\`ts title="src/lib/retry.ts" wrap {4-6} del={10} ins={11}
export async function retry<T>(task: () => Promise<T>, attempts = 3): Promise<T> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await task();
    } catch (error) {
      lastError = error;
      if (attempt === attempts) break;
      await sleep(100);
      await sleep(2 ** attempt * 100);
    }
  }

  throw lastError;
}
\`\`\`

## Frames

\`\`\`bash frame="terminal" title="pnpm test"
pnpm test -- --run

 ✓ src/utils/slug.test.ts (4 tests)
\`\`\`

## Inline markers

\`\`\`ts title="src/middleware.ts" mark="session"
const session = await auth.verify(request.headers.get("authorization"));

if (!session) {
  return new Response("Unauthorized", { status: 401 });
}

return next();
\`\`\`

## Wrapping

\`\`\`css title="src/styles/grid.css" wrap
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 22rem), 1fr));
  grid-template-areas: "header header header" "sidebar main aside" "footer footer footer";
}
\`\`\`

## Setup

\`\`\`js title="ec.config.mjs"
import { defineEcConfig } from "astro-expressive-code";

export default defineEcConfig({
  themes: ["github-light", "github-dark"],
});
\`\`\`
`,
  },
  {
    dir: resolve(postsRoot, "e2e-category-post"),
    content: `---
isDraft: false
subHeadline: "Generated for category E2E tests."
headline: "E2E Category Fixture Post"
excerpt: "Temporary post generated during E2E test runs to verify category navigation."
category: "CI-CD"
publishDate: 2026-07-30
---

Temporary fixture content for category E2E tests.
`,
  },
  {
    dir: resolve(postsRoot, "e2e-mermaid-wide"),
    content: `---
isDraft: false
subHeadline: "Generated for wide Mermaid E2E tests."
headline: "E2E Wide Mermaid Fixture Post"
excerpt: "Temporary post generated during E2E test runs to verify wide diagrams break out and reflow."
category: "CI-CD"
publishDate: 2026-07-30
---

\`\`\`mermaid Build pipeline
flowchart LR
  MDX[MDX post] --> P[Sätteri plugin]
  P --> M[Mermaid component]
  M --> S[Pele SVG]
  S --> HTML[Static HTML]
\`\`\`
`,
  },
];

export async function seedE2eFixtures() {
  for (const { dir, content } of fixtures) {
    await mkdir(dir, { recursive: true });
    await writeFile(resolve(dir, "index.mdx"), content, "utf8");
  }
}

export async function cleanupE2eFixtures() {
  await Promise.all(fixtures.map(({ dir }) => rm(dir, { recursive: true, force: true })));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (process.argv.includes("--clean")) {
    await cleanupE2eFixtures();
  } else {
    await seedE2eFixtures();
  }
}
