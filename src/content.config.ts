import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const posts = glob({ base: './src/content/blog', pattern: '**/*.{md,mdx}' });

const blog = defineCollection({
  loader: {
    ...posts,
    async load(context) {
      // glob 在没有匹配文件时会提前返回，先清理已删除文章，避免最后一篇仍生成页面。
      const root = fileURLToPath(context.config.root);
      for (const [id, entry] of context.store.entries()) {
        if (entry.filePath && !existsSync(resolve(root, entry.filePath))) context.store.delete(id);
      }
      await posts.load(context);
    },
  },
  schema: ({ image }) =>
    z.object({
      draft: z.boolean().default(false),
      title: z.string(),
      summary: z.string(),
      pubDate: z.coerce.date(),
      time: z.string().optional(),
      updatedDate: z.coerce.date().optional(),
      image: z.optional(image()),
      tags: z.array(z.string()).optional(),
      column: z.string().optional(),
      columnJoined: z.string().optional(),
      author: z.string().optional(),
    }),
});

export const collections = { blog };
