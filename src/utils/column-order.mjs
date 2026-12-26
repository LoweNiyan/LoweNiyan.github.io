// A new membership gets a new key even when an article rejoins a column.
export function orderArticles(column, articles) {
  const ranks = new Map(column.order.map((key, index) => [key, index]));
  const rank = (post) => ranks.get(post.key) ?? ranks.size;
  return [...articles].sort((a, b) => {
    if (column.sort === 'manual') {
      return rank(a) - rank(b) || a.key.localeCompare(b.key);
    }
    const byDate = a.date.localeCompare(b.date);
    return (column.sort === 'desc' ? -byDate : byDate) || a.key.localeCompare(b.key);
  });
}
