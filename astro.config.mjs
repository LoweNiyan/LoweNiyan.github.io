// @ts-check
import { oppoVariants } from './scripts/fonts.mjs';
import { defineConfig, fontProviders } from 'astro/config';
import { unified } from '@astrojs/markdown-remark';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import { remarkDefinitionList, defListHastHandlers } from 'remark-definition-list';
import { findAndReplace } from 'mdast-util-find-and-replace';

import sitemap from "@astrojs/sitemap";

// Reserve single tildes for subscripts and keep ~~deletions~~ in GFM.
function remarkScripts() {
  return tree => {
    findAndReplace(tree, [
      [/([~^])(?<!\1\1)([^\s~^]+)\1(?!\1)/g, (_, marker, value) => ({
        type: 'emphasis',
        data: { hName: marker === '^' ? 'sup' : 'sub' },
        children: [{ type: 'text', value }],
      })],
    ], { ignore: ['linkReference', 'code', 'inlineCode', 'math', 'inlineMath'] });
  };
}

// https://astro.build/config
export default defineConfig({
  site: "https://nyan.work",
  trailingSlash: "never",
  vite: {
    // Astro emits these endpoint URLs after Vite processes the stylesheet.
    build: { rolldownOptions: { external: [/^\/fonts\/crt\/(?:song-1[2346]|title)\.woff2$/] } },
    // 编辑器以 --host 启动预览，和 npm run dev 并行时分开写入预构建缓存。
    cacheDir: process.argv.includes('--host') ? 'node_modules/.vite-host' : 'node_modules/.vite',
    optimizeDeps: { include: ['giscus'] },
  },
  markdown: {
    shikiConfig: {
      themes: { dark: 'github-dark', light: 'github-light' },
      defaultColor: 'dark',
    },
    processor: unified({
      gfm: false,
      remarkPlugins: [
        [remarkGfm, { singleTilde: false }],
        remarkMath, remarkDefinitionList, remarkScripts,
      ],
      remarkRehype: { handlers: defListHastHandlers },
      rehypePlugins: [rehypeKatex],
    }),
  },

  redirects: {
    '/blog': '/moments#index',
  },

  fonts: [
      {
          provider: fontProviders.local(),
          name: 'TianChengBit',
          cssVariable: '--font-pixel-7',
          fallbacks: [],
          options: {
              variants: [
                  {
                      src: ['./src/assets/fonts/TianChengBit-Regular.otf'],
                      weight: 'normal',
                      style: 'normal',
                      display: 'swap',
                  }
              ],
          },
      },
      {
          provider: fontProviders.local(),
          name: 'Good Old DOS',
          cssVariable: '--font-pixel-dos',
          fallbacks: [],
          options: {
              variants: [
                  {
                      src: ['./src/assets/fonts/Good Old DOS.ttf'],
                      weight: 'normal',
                      style: 'normal',
                      display: 'swap',
                  }
              ],
          },
      },
      {
          name: "JetBrains Mono",
          cssVariable: "--font-mono",
          provider: fontProviders.fontsource(),
          fallbacks: ["monospace"],
      },
      {
          name: "Rubik",
          cssVariable: "--font-rubik",
          provider: fontProviders.fontsource(),
      },
      {
          provider: fontProviders.local(),
          name: "OPPOSans",
          cssVariable: "--font-opposans",
          options: { variants: await oppoVariants() },
      },
	],

  integrations: [sitemap({ filter: url => !/^\/secretnya\/?$/.test(new URL(url).pathname) })],
});
