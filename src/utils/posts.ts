import { getCollection } from 'astro:content';

// Keep every public entry point, including direct article URLs, on the same filter.
export const publishedPosts = () => getCollection('blog', ({ data }) => !data.draft);
