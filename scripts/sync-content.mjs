import { cp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const sourceRoot = process.argv[2];

if (!sourceRoot) {
  throw new Error("Usage: node scripts/sync-content.mjs <content-repository>");
}

const projectRoot = resolve(import.meta.dirname, "..");
const source = resolve(sourceRoot);
const targets = [
  ["post", "post"],
  ["shortpost", "note"],
];

const replacements = [
  ["import Video from '@/components/atoms/video/Video.astro';\n\n", ""],
  ["@/components/atoms/spotlight-card/SpotlightCard.astro", "@/components/legacy/ContentCard.astro"],
  ["@/components/atoms/spotlight-cards-gallery/SpotlightCardsGallery.astro", "@/components/legacy/CardGallery.astro"],
  [
    /@\/components\/post\/watch-vs-usewatch-in-react-hook-form\/WatchExample(?:One|Two|Three)\.astro/g,
    "@/components/legacy/InteractiveExample.astro",
  ],
  [
    "@/components/post/async-javascript-visualized-with-ease-episode-2/EventDemoButton.astro",
    "@/components/legacy/EventDemoButton.astro",
  ],
  [
    "@/components/post/understanding-the-use-cases-of-useref/UseStateInput.jsx",
    "@/components/legacy/UseStateInput.astro",
  ],
  ["<UseStateInput client:idle />", "<UseStateInput />"],
];

async function migrateMdx(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) {
      await migrateMdx(path);
    } else if (entry.name.endsWith(".mdx")) {
      const original = await readFile(path, "utf8");
      const migrated = replacements.reduce(
        (contents, [from, to]) => contents.replaceAll(from, to),
        original,
      );
      if (migrated !== original) await writeFile(path, migrated);
    }
  }
}

for (const [sourceDirectory, targetDirectory] of targets) {
  const destination = resolve(projectRoot, "src/content", targetDirectory);
  await rm(destination, { recursive: true, force: true });
  await cp(resolve(source, sourceDirectory), destination, { recursive: true });
  await migrateMdx(destination);
}

console.log("Synchronized Obsidian posts and shortposts into Print content collections.");
