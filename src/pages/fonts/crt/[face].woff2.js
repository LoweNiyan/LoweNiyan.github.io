import { readFile } from 'node:fs/promises';
import subsetFont from 'subset-font';

// Astro prerenders these files for deployment. In dev each request picks up
// the latest page source, even when the dev server stays open during edits.
const faces = ['song-12', 'song-13', 'song-14', 'song-16', 'title'];

export function getStaticPaths() {
  return faces.map(face => ({ params: { face } }));
}

export async function GET({ params: { face } }) {
  if (!faces.includes(face)) return new Response(null, { status: 404 });
  const [about, connect, master] = await Promise.all([
    readFile('src/pages/about.astro', 'utf8'),
    readFile('src/pages/connect.astro', 'utf8'),
    readFile(`src/assets/fonts/crt/${face}.woff`),
  ]);
  // Latin and the three interface symbols have their own hand-aligned faces.
  const chinese = (about + connect).replace(/[\x00-\x7f▶✉✿]/g, '');
  const ascii = face === 'title' ? Array.from({ length: 95 }, (_, i) => String.fromCharCode(i + 32)).join('') : '';
  const font = await subsetFont(master, chinese + ascii, { targetFormat: 'woff2' });
  return new Response(font, { headers: {
    'Content-Type': 'font/woff2',
    ...(import.meta.env.DEV && { 'Cache-Control': 'no-store' }),
  } });
}
