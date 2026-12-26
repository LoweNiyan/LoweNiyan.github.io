import type { CollectionEntry } from 'astro:content';
import { orderArticles } from './column-order.mjs';

type Definition = {
  name: string;
  summary: string;
  image: string;
  sort: 'asc' | 'desc' | 'manual';
  order: string[];
};
type Entry = { id: string; title: string; key: string; date: string; updated: string };
export type Column = Definition & { id: string; articles: Entry[] };

const definitions = import.meta.glob<Definition>('../content/columns/*.json', {
  eager: true, import: 'default',
});

export function columnsFor(posts: CollectionEntry<'blog'>[]) {
  const columns = new Map<string, Column>();
  for (const { id, data } of posts) {
    if (!data.column || data.draft) continue;
    const key = data.column;
    const info = definitions['../content/columns/' + key + '.json'];
    if (!info) throw Error('文章 ' + id + ' 引用了不存在的专栏 ' + key);
    if (!columns.has(key)) columns.set(key, { ...info, id: key, articles: [] });
    const day = data.pubDate.toISOString().slice(0, 10);
    columns.get(key)!.articles.push({
      id, title: data.title, key: data.columnJoined || id,
      date: day + 'T' + (data.time || '00:00'),
      updated: (data.updatedDate ?? data.pubDate).toISOString().slice(0, 10),
    });
  }
  for (const column of columns.values()) column.articles = orderArticles(column, column.articles);
  return columns;
}
