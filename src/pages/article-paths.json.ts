import { publishedPosts } from '../utils/posts';

export async function GET() {
  const posts = await publishedPosts();
  return Response.json(posts.map(post => '/blog/' + post.id));
}
