export function commentTheme(light) {
  const file = light ? 'giscus-light.css' : 'giscus_custom_theme.css';
  return new URL(file, import.meta.env.SITE).href;
}
