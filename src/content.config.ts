import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";

const socialSchema = z.object({
  name: z.string(),
  url: z.url(),
});

// Optional author identity for bylines and structured data. Leave unset to
// attribute the site to the brand itself (an Organization in JSON-LD).
const authorSchema = z.object({
  name: z.string(),
  url: z.url().optional(),
  sameAs: z.array(z.url()).optional(),
});

// Optional support callout shown after each post: a message plus one or more
// links (a GitHub star, a sponsor page, ...). `message` is plain text with
// `{name}` replaced by the brand name and `{links}` by the links (appended
// after the message when `{links}` is absent); leave it unset for the
// translated default. Leave the whole block unset to show nothing.
const supportMeSchema = z.object({
  message: z.string().min(1).optional(),
  links: z.array(socialSchema).min(1),
});

// Optional pre-rendered video version of a post (e.g. a short explainer
// rendered once by an external pipeline and hosted on a CDN/object storage).
// The theme only presents it — a player plus VideoObject structured data —
// and never renders video during a site build. `src`/`poster` may be absolute
// URLs or site-relative paths; `duration` is in seconds.
const postVideoSchema = z.object({
  src: z.string().min(1),
  poster: z.string().min(1).optional(),
  duration: z.number().positive().optional(),
});

// Trimmed-down version of web-dong-blog's post schema. MVP only:
// no icon, no themeColor, no series.
const postSchema = z.object({
  isDraft: z.boolean().default(true),
  headline: z.string(),
  subHeadline: z.string(),
  excerpt: z.string(),
  category: z.string().default("unsorted"),
  publishDate: z.date(),
  lastModifiedDate: z.date().optional(),
  video: postVideoSchema.optional(),
});

// `url` is a language-relative path (the language prefix and deployment base
// are added when rendering).
const navigationItemSchema = z.object({
  name: z.string(),
  url: z.string(),
  /** Hide this item below the desktop (`md`) breakpoint. */
  hideOnMobile: z.boolean().optional(),
});

const noteSchema = z.object({
  headline: z.string(),
  publishDate: z.date(),
  category: z.string().default("unsorted"),
  social: z
    .object({
      threads: z.string().optional(),
    })
    .optional(),
});

// Per-language site configuration in src/content/website/{lang}/config.json.
//
// Each entry's `id` is its language code, so read it with:
//
//   const config = await getSiteConfig(lang); // src/utils/siteConfig.ts
const website = defineCollection({
  loader: glob({
    pattern: "*/config.json",
    base: "./src/content/website",
    generateId: ({ entry }) => entry.split("/")[0],
  }),
  schema: z.object({
    brand: z.object({
      name: z.string(),
      // Short tagline used as the homepage <title> ("slogan · name"). Keep it
      // brief — unlike `description`, which may be a full paragraph, a slogan
      // has to survive title truncation in search results. Leave unset to
      // title the homepage with the brand name alone.
      slogan: z.string().optional(),
      description: z.string(),
      copyright: z.union([
        z.string(),
        z.object({
          text: z.string(),
          url: z.string().optional(),
        }),
      ]),
      socials: z.array(socialSchema),
      author: authorSchema.optional(),
      supportMe: supportMeSchema.optional(),
    }),
    navigation: z.array(navigationItemSchema),
  }),
});

// Turn "hello-world/index.md" into "hello-world".
const legacySlug = ({ entry }: { entry: string }) =>
  entry.replace(/\.[^/.]+$/, "").replace(/\/index$/, "");

export const collections = {
  website,
  post: defineCollection({
    loader: glob({
      pattern: "**/*.{md,mdx}",
      base: "./src/content/post",
      generateId: legacySlug,
    }),
    schema: postSchema,
  }),
  note: defineCollection({
    loader: glob({
      pattern: "**/*.{md,mdx}",
      base: "./src/content/note",
      generateId: legacySlug,
    }),
    schema: noteSchema,
  }),
};
