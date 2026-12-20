import rss from '@astrojs/rss';
import { getCollection } from 'astro:content';
import type { APIContext } from 'astro';
import { SITE_TITLE, SITE_DESCRIPTION } from '../consts';

export async function GET({ site }: APIContext) {
  const posts = await getCollection('blog');
  return rss({
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    site: site!,
    trailingSlash: false,
    items: posts.sort((a, b) => b.data.pubDate.getTime() - a.data.pubDate.getTime())
      .map(({ id, data }) => ({
        title: data.title,
        description: data.summary,
        pubDate: data.pubDate,
        link: '/blog/' + id,
      })),
  });
}
