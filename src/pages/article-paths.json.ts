import { getCollection } from 'astro:content';

export async function GET() {
  const posts = await getCollection('blog');
  return Response.json(posts.map(post => '/blog/' + post.id));
}
