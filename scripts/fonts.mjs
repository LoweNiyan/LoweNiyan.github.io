import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import subsetFont from 'subset-font';

// Rebuild the character set at startup and on every production build.
// Characters entered at runtime fall back to the system sans-serif.
export async function oppoVariants() {
  const files = readdirSync('src', { recursive: true })
    .filter(file => /\.(astro|mdx?|[jt]s|css|json)$/.test(file));
  const text = files.map(file => readFileSync('src/' + file, 'utf8')).join('');
  const chars = [...new Set(text)].sort().join('');
  const out = './.astro/subsets';
  mkdirSync(out, { recursive: true });
  const variants = [];
  for (const [weight, face] of [[400, 'R'], [700, 'B']]) {
    const original = readFileSync('./src/assets/fonts/OPPOSans/OPPOSans-' + face + '.ttf');
    const path = out + '/oppo-' + weight + '.woff2';
    writeFileSync(path, await subsetFont(original, chars, { targetFormat: 'woff2' }));
    variants.push({ weight, style: 'normal', display: 'swap', src: [path] });
  }
  return variants;
}
